// Prøver docs/drift/ferdigstill.sh uten Docker, systemd eller nett: falske programmer (docker, ip, ss, getent, curl, systemctl)
// først i PATH, i en midlertidig kopi av docs/drift. Sjekker at skriptet er trygt å kjøre flere ganger, at --sjekk ikke
// endrer noe, at Caddy ikke startes før DNS stemmer, og at hemmeligheter og IP-adresser aldri skrives ut.
// Kjør: npm run check:ferdigstill. Krever Linux og bash. Må kjøres som root (skriptet krever det); ellers hoppes det over.
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

if (process.platform !== 'linux' || process.getuid() !== 0) { console.log('hopper over: ferdigstill.sh krever Linux og root.'); process.exit(0); }
const IP = '203.0.113.7', WG = '10.8.0.1', ANNEN = '198.51.100.9'; // dokumentasjonsadresser (RFC 5737) og WireGuard-adressen fra guiden
const NOKKEL = 'age1' + 'q'.repeat(58), NOKKEL2 = 'age1' + 'p'.repeat(58);
let failures = 0;
const check = (ok, what, extra = '') => { console.log(`${ok ? '✓' : '✗'} ${what}`); if (!ok) { failures++; if (extra) console.log(extra.replace(/^/gm, '    ')); } };
const roots = [];

function oppsett() {
  const t = mkdtempSync(join(tmpdir(), 'husvett-ferdig-')); roots.push(t);
  const bin = join(t, 'bin'), drift = join(t, 'drift'), units = join(t, 'units'), backup = join(t, 'backup'), state = join(t, 'state');
  for (const d of [bin, units, state]) mkdirSync(d);
  cpSync('docs/drift', drift, { recursive: true, filter: (f) => !/\.env\.drift$|\/backup$/.test(f) });
  const fake = (name, body) => { const f = join(bin, name); writeFileSync(f, `#!/usr/bin/env bash\n${body}\n`); chmodSync(f, 0o755); };
  fake('docker', `echo "$*" >> "$STATE/docker.log"
case "$*" in
  *"up -d --build app"*) [[ -n "\${F_BYGG_FEIL:-}" ]] && exit 1; touch "$STATE/app" ;;
  *"up -d") touch "$STATE/caddy" ;;
  *"ps -q app") [[ -f "$STATE/app" ]] && echo appid; true ;;
  *"ps -q --status running caddy") [[ -f "$STATE/caddy" ]] && echo caddyid; true ;;
  "ps --no-trunc"*) echo "annen1|/srv/annet"; [[ -f "$STATE/app" ]] && echo "vaar|$DRIFT_T"; [[ -n "\${F_BORTE:-}" && -f "$STATE/app" ]] || echo "annen2|" ;;
  "ps --format"*) [[ -n "\${F_CONTAINER:-}" ]] && echo "c1|deres-proxy|0.0.0.0:80->80/tcp, 0.0.0.0:443->443/tcp"; echo "c2|deres-app|3000/tcp" ;;
  *NetworkSettings*) echo "\${F_NETT:-bridge edge} " ;;
  "network inspect edge") ;;
  "network inspect"*) exit 1 ;;
  *"ps -q husvett-inngang") [[ -f "$STATE/app" ]] && echo inngangid; true ;;
  inspect*) [[ -n "\${F_SYK:-}" ]] && echo unhealthy || echo healthy ;;
  "volume ls -q") echo "\${F_VOLUM:-annet_volum}" ;;
esac`);
  fake('ip', `case "$*" in
  "-6 -o addr"*) echo "2: eth0 inet6 2001:db8::7/64" ;;
  *"route get"*) echo "1.1.1.1 via 203.0.113.1 dev eth0 src \${F_IP:-${IP}} uid 0" ;;
  *addr*) echo "1: lo inet 127.0.0.1/8"; echo "2: eth0 inet ${IP}/24"; echo "3: wg0 inet ${WG}/24" ;;
esac`);
  fake('ss', `case "$*" in *:80*:443*|*:443*) ;; *) p="\${2//[^0-9]/}"; [[ " \${F_PORTER:-} " == *" $p "* ]] && echo "LISTEN 0 1 127.0.0.1:$p 0.0.0.0:*"; exit 0 ;; esac
echo "LISTEN 0 1 \${F_LYTTER:-${WG}:443} 0.0.0.0:*"`);
  fake('getent', `if [[ "$1" == ahostsv4 ]]; then a="\${F_A:-${IP}}"; [[ "$2" == www.* ]] && a="\${F_A_WWW:-$a}"; [[ "$a" == ingen ]] && exit 2; echo "$a STREAM $2"; echo "$a DGRAM"
else [[ -n "\${F_AAAA:-}" ]] && echo "$F_AAAA STREAM $2" || echo "::ffff:${IP} STREAM $2"; fi`);
  fake('curl', '[[ ( -f "$STATE/caddy" || -n "${F_PROXY_OK:-}" ) && -z "${F_NEDE:-}" ]] && echo \'{"status":"ok","dbOk":true}\' || exit 7');
  fake('age', 'exit 0');
  fake('systemctl', `echo "$*" >> "$STATE/systemctl.log"
case "$*" in
  "start husvett-backup.service") [[ -n "\${F_KOPI_FEIL:-}" ]] && exit 1; echo x > "$HUSVETT_BACKUP_DEST/middag-20260101T000000Z.sqlite.age" ;;
  enable*) touch "$STATE/timer" ;;
  is-enabled*) [[ -f "$STATE/timer" ]] ;;
esac`);
  const kjor = (args = [], env = {}) => {
    const r = spawnSync('bash', [join(drift, 'ferdigstill.sh'), ...args], { encoding: 'utf8', env: {
      PATH: `${bin}:${process.env.PATH}`, STATE: state, DRIFT_T: drift, HUSVETT_UNIT_DIR: units, HUSVETT_BACKUP_ENV: join(t, 'backup.env'), HUSVETT_BACKUP_DEST: backup, HUSVETT_WAIT_S: '1', ...env } });
    return { code: r.status, ut: r.stdout + r.stderr };
  };
  const les = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
  return { t, drift, units, backup, kjor, env: () => les(join(drift, '.env.drift')), envFil: join(drift, '.env.drift'),
    docker: () => les(join(state, 'docker.log')), backupEnv: () => les(join(t, 'backup.env')) };
}
const verdi = (env, k) => env.split('\n').filter((l) => l.startsWith(`${k}=`)).map((l) => l.slice(k.length + 1));
const lekker = (o, ut) => [IP, ANNEN, WG, verdi(o.env(), 'SYNC_SECRET')[0]].some((s) => s && ut.includes(s));

{ // --sjekk på en tom server
  const o = oppsett(); const for_ = readdirSync(o.drift).join();
  const r = o.kjor(['--sjekk']);
  check(r.code === 1 && /Miljøfilen \.env\.drift er ikke laget/.test(r.ut) && /Appen kjører ikke/.test(r.ut), '--sjekk på tom server: 1 og en liste over det som mangler', r.ut);
  check(readdirSync(o.drift).join() === for_ && readdirSync(o.units).length === 0 && !/up -d/.test(o.docker()), '--sjekk endrer ingenting og starter ingenting', o.docker());
}
{ // Første kjøring, DNS peker fortsatt på webhotellet, så DNS i orden, så backup
  const o = oppsett();
  let r = o.kjor([], { F_A: ANNEN, F_AAAA: '2001:db8::1' }); const env1 = o.env();
  check(r.code === 1 && /DNS: husvett\.no peker ikke/.test(r.ut) && /DNS: www\.husvett\.no har en AAAA/.test(r.ut), 'gammel DNS: sier hva som må endres for A og AAAA', r.ut);
  check(/up -d --build app/.test(o.docker()) && !/up -d$/m.test(o.docker()), 'gammel DNS: appen startes, Caddy ikke');
  check(/^[0-9a-f]{64}$/.test(verdi(env1, 'SYNC_SECRET')[0]) && verdi(env1, 'SYNC_SECRET').length === 1, 'SYNC_SECRET er laget (64 heksadesimale tegn), én linje');
  check(verdi(env1, 'PUBLIC_BIND_IP').join() === IP, 'PUBLIC_BIND_IP er serverens offentlige adresse, én linje');
  check(verdi(env1, 'DOMENE').join() === 'husvett.no' && verdi(env1, 'SYNC_RETENTION_DAYS').join() === '730' && env1.split('\n').length === readFileSync('docs/drift/env.eksempel', 'utf8').split('\n').length, 'resten av malen er uendret');
  check((statSync(o.envFil).mode & 0o777) === 0o600, '.env.drift har rettighet 600');
  check(!lekker(o, r.ut), 'utskriften har verken hemmelighet eller IP-adresser', r.ut);

  r = o.kjor();
  check(r.code === 1 && /up -d$/m.test(o.docker()) && /svarer med gyldig sertifikat/.test(r.ut) && /Sikkerhetskopi er ikke satt opp/.test(r.ut), 'riktig DNS: Caddy startes; bare backup gjenstår', r.ut);
  check(o.env() === env1, 'andre kjøring endrer ikke .env.drift');

  r = o.kjor(['--backup-nokkel', NOKKEL], { F_KOPI_FEIL: '1' });
  check(r.code === 2 && /Sikkerhetskopien feilet/.test(r.ut), 'kopi som feiler: stopper med forklaring', r.ut);
  r = o.kjor(['--backup-nokkel', NOKKEL]);
  check(r.code === 0 && /er på plass/.test(r.ut), 'med offentlig nøkkel: alt på plass gir 0', r.ut);
  check(o.backupEnv() === `BACKUP_AGE_RECIPIENT=${NOKKEL}\nBACKUP_DIR=${o.backup}\n` && (statSync(join(o.t, 'backup.env')).mode & 0o777) === 0o600, 'backup.env er riktig og har rettighet 600');
  check(readdirSync(o.units).sort().join() === 'husvett-backup.service,husvett-backup.timer,husvett-driftstatus-feil.service,husvett-driftstatus.service,husvett-driftstatus.timer', 'fem systemd-filer er laget');
  const unit = join(o.units, 'husvett-backup.service'); writeFileSync(unit, readFileSync(unit, 'utf8') + '# egen linje (rclone)\n');
  r = o.kjor();
  check(r.code === 0 && readFileSync(unit, 'utf8').includes('egen linje'), 'egne tillegg i systemd-filene beholdes ved ny kjøring', r.ut);
  check(o.kjor(['--sjekk']).code === 0, '--sjekk gir 0 når alt er på plass');
  r = o.kjor(['--backup-nokkel', NOKKEL2]);
  check(r.code === 2 && o.backupEnv().includes(NOKKEL), 'en annen nøkkel overskriver ikke den som er satt', r.ut);
  check(!/down|prune|volume rm|volume create/.test(o.docker()), 'ingen kommandoer som stopper eller sletter noe');
}
{ // Vei B: webserver rett på serveren
  const o = oppsett(); const opptatt = { F_LYTTER: '0.0.0.0:443' };
  let r = o.kjor(['--bak-proxy', 'vert'], { ...opptatt, F_PORTER: '8790', F_AAAA: '2001:db8::7' }); const env = o.env();
  check(verdi(env, 'COMPOSE_FILE').join() === 'docker-compose.yml:docker-compose.bak-proxy.yml' && verdi(env, 'APP_PORT').join() === '8791' && !verdi(env, 'PUBLIC_BIND_IP').length, 'vert: riktig Compose-fil, første ledige port, ingen PUBLIC_BIND_IP', r.ut);
  check(r.code === 1 && /videresending til http:\/\/127\.0\.0\.1:8791 \(avsnitt 6B eller 6C\)/.test(r.ut) && /up -d --build app$/m.test(o.docker()) && !/up -d$/m.test(o.docker()), 'vert: appen startes, egen Caddy ikke, og målet står i utskriften', r.ut);
  check(!/AAAA/.test(r.ut) && /andre containerne på serveren kjører som før/.test(r.ut) && !lekker(o, r.ut), 'vert: serverens egen AAAA er greit, og andre containere er uendret', r.ut);
  r = o.kjor([], { ...opptatt, F_PROXY_OK: '1', F_PORTER: '8791' });
  check(o.env() === env && /svarer med gyldig sertifikat/.test(r.ut) && r.code === 1, 'vert: ny kjøring uten valg husker veien og porten; bare backup gjenstår', r.ut);
  r = o.kjor([], { ...opptatt, F_AAAA: '2001:db8::99' }); check(/AAAA-oppføring som ikke peker/.test(r.ut), 'vert: fremmed AAAA må fjernes', r.ut);
  r = o.kjor([], { ...opptatt, F_IP: '192.168.1.5' }); check(r.code === 1 && /kontroller selv/.test(r.ut), 'vert: intern adresse (NAT) stopper ikke', r.ut);
  r = o.kjor(['--bak-proxy', 'edge'], opptatt); check(r.code === 2 && o.env() === env, 'bytte av vei gjøres ikke av skriptet', r.ut);
}
{ // Vei B: webserver i Docker
  let o = oppsett(); const opptatt = { F_LYTTER: '0.0.0.0:443', F_CONTAINER: '1' };
  let r = o.kjor(['--bak-proxy', 'edge'], opptatt); const env = o.env();
  check(verdi(env, 'PROXY_NETWORK').join() === 'edge' && verdi(env, 'COMPOSE_FILE').join() === 'docker-compose.yml:docker-compose.bak-proxy-docker.yml', 'docker: riktig Compose-fil og nettverk', r.ut);
  check(r.code === 1 && /http:\/\/husvett-inngang:8787 \(avsnitt 6D\)/.test(r.ut) && /up -d --build app husvett-inngang$/m.test(o.docker()), 'docker: appen og inngangen startes, og målet står i utskriften', r.ut);
  check(!/network (connect|create|rm)|restart|stop|exec/.test(o.docker()), 'docker: andres nettverk og containere endres ikke', o.docker());
  r = o.kjor(['--sjekk'], { ...opptatt, F_PROXY_OK: '1' }); check(o.env() === env && /svarer med gyldig/.test(r.ut), 'docker: --sjekk endrer ikke noe', r.ut);
  o = oppsett(); r = o.kjor([ '--bak-proxy', 'edge'], { ...opptatt, F_BORTE: '1' }); check(r.code === 1 && /1 container\(e\) som ikke er våre/.test(r.ut), 'en annen container forsvinner under oppstart: sier fra', r.ut);
  for (const n of ['finnesikke', 'bridge', 'host']) { o = oppsett(); r = o.kjor(['--bak-proxy', n], opptatt); check(r.code === 2 && !verdi(o.env(), 'COMPOSE_FILE').length && !/up -d/.test(o.docker()), `docker: nettverket «${n}» avvises før noe startes`, r.ut); }
  check(oppsett().kjor(['--bak-proxy']).code === 2, '--bak-proxy uten verdi gir 2');
}
{ // Stopp i stedet for å gjette
  let o = oppsett();
  let r = o.kjor([], { F_IP: '192.168.1.5' });
  check(r.code === 2 && /NAT/.test(r.ut) && !/up -d/.test(o.docker()), 'intern adresse (NAT): stopper før noe startes', r.ut);
  o = oppsett(); writeFileSync(o.envFil, `DOMENE=husvett.no\nSYNC_SECRET=egen\nPUBLIC_BIND_IP=${WG}\n`);
  r = o.kjor(); check(r.code === 2 && /intern adresse/.test(r.ut), 'WireGuard-adressen i PUBLIC_BIND_IP: stopper', r.ut);
  o = oppsett(); writeFileSync(o.envFil, `DOMENE=husvett.no\nSYNC_SECRET=egen\nPUBLIC_BIND_IP=${ANNEN}\n`);
  r = o.kjor(); check(r.code === 2 && /finnes ikke på denne serveren/.test(r.ut) && !lekker(o, r.ut), 'adresse som ikke finnes på serveren: stopper', r.ut);
  o = oppsett(); writeFileSync(o.envFil, `DOMENE=husvett.no\nSYNC_SECRET=egen\nCOMPOSE_FILE=a.yml:b.yml\n`);
  r = o.kjor(); check(r.code === 2 && /ikke kjenner/.test(r.ut), 'ukjent COMPOSE_FILE: stopper', r.ut);
  o = oppsett(); r = o.kjor([], { F_VOLUM: 'husvett_middag-data' });
  check(r.code === 2 && /DATA_VOLUME/.test(r.ut) && !/up -d/.test(o.docker()), 'et annet datavolum finnes: stopper før appen startes med tom database', r.ut);
  o = oppsett(); r = o.kjor([], { F_LYTTER: '0.0.0.0:443' });
  check(r.code === 2 && /port 80 eller 443/.test(r.ut) && /--bak-proxy vert/.test(r.ut) && !/up -d/.test(o.docker()), 'port 443 opptatt på alle adresser: starter ingenting og foreslår vei B', r.ut);
  o = oppsett(); r = o.kjor([], { F_LYTTER: '0.0.0.0:443', F_CONTAINER: '1' });
  check(r.code === 2 && /«deres-proxy»/.test(r.ut) && /nettverkene: edge\./.test(r.ut) && !/bridge/.test(r.ut), 'webserver i Docker: navngir containeren og nettverket som kan brukes', r.ut);
  r = o.kjor(['--sjekk'], { F_LYTTER: '0.0.0.0:443', F_CONTAINER: '1', F_NETT: 'bridge' });
  check(r.code === 1 && /ikke på et eget Docker-nettverk/.test(r.ut), 'webserver bare på standardnettverket: sier fra', r.ut);
  o = oppsett(); r = o.kjor([], { F_BYGG_FEIL: '1' }); check(r.code === 2 && /kunne ikke bygges/.test(r.ut), 'bygg som feiler: stopper', r.ut);
  o = oppsett(); r = o.kjor([], { F_SYK: '1' }); check(r.code === 2 && /ble ikke frisk/.test(r.ut), 'app som ikke blir frisk: stopper', r.ut);
  o = oppsett(); r = o.kjor([], { F_NEDE: '1' }); check(r.code === 1 && /svarer ikke herfra/.test(r.ut), 'nettadressen svarer ikke: står som gjenstående', r.ut);
  o = oppsett(); r = o.kjor([], { F_A_WWW: 'ingen' }); check(r.code === 1 && /www\.husvett\.no har ingen A/.test(r.ut) && !/up -d$/m.test(o.docker()), 'www uten A-oppføring: Caddy venter', r.ut);
  const privat = 'AGE-SECRET-KEY-1' + 'Q'.repeat(58);
  r = o.kjor(['--backup-nokkel', privat]); check(r.code === 2 && /PRIVATE/.test(r.ut) && !r.ut.includes(privat), 'privat nøkkel avvises og gjentas ikke', r.ut);
  check(o.kjor(['--backup-nokkel', 'age1kort']).code === 2 && o.kjor(['--tull']).code === 2, 'ugyldig nøkkel og ukjent valg gir 2');
  r = o.kjor(['--hjelp']); check(r.code === 0 && /--sjekk/.test(r.ut) && !/^#/m.test(r.ut), '--hjelp gir 0', r.ut);
}
for (const t of roots) rmSync(t, { recursive: true, force: true });
console.log(failures ? `\n${failures} prøve(r) feilet.` : '\nFerdigstill: alle prøver bestått.');
process.exit(failures ? 1 : 0);
