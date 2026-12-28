#!/usr/bin/env bash
# Gjør ferdig Husvett på serveren med én kommando: egen Caddy (vei A) eller bak serverens webserver (vei B). Se
# docs/installasjon-ubuntu.md, avsnitt 0C.
#
#   sudo ./ferdigstill.sh                          sett opp og start det som mangler
#   sudo ./ferdigstill.sh --backup-nokkel age1…    i tillegg: daglig kryptert kopi (den OFFENTLIGE nøkkelen)
#   sudo ./ferdigstill.sh --bak-proxy vert         port 80/443 er opptatt av en webserver rett på serveren
#   sudo ./ferdigstill.sh --bak-proxy <nettverk>   … av en webserver i Docker, som står på dette Docker-nettverket
#   sudo ./ferdigstill.sh --sjekk                  bare se hva som mangler; endrer ingenting
#
# Trygt å kjøre flere ganger: verdier og filer som finnes, beholdes. Skriptet
#   1. lager .env.drift fra malen hvis den mangler, og SYNC_SECRET hvis den ikke er laget (vises aldri)
#   2. finner serverens offentlige IPv4-adresse (vises aldri), og sier fra hvis port 80/443 er opptatt
#   3. bygger og starter appen, og venter til den er frisk
#   4. vei A: starter Caddy (HTTPS) FØRST når DNS for domenet og www peker hit; ellers sier det hva som må endres
#      vei B: sier hva som må legges inn i webserveren; den endres aldri av skriptet
#   5. setter opp daglig sikkerhetskopi og driftsstatus (systemd), når den offentlige nøkkelen er oppgitt
# Det rører ikke brannmur, SSH, WireGuard, brukere, Docker-oppsettet, git eller andre prosjekter, og sletter ingenting.
#
# Utgangskode: 0 = alt er på plass, 1 = noe gjenstår (står i listen til slutt), 2 = stoppet på en feil.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
DRIFT="$PWD"
ENV_FILE="$DRIFT/.env.drift"
UNIT_DIR="${HUSVETT_UNIT_DIR:-/etc/systemd/system}"
BACKUP_ENV="${HUSVETT_BACKUP_ENV:-/srv/husvett/backup.env}"
BACKUP_DEST="${HUSVETT_BACKUP_DEST:-/srv/husvett/backup}"
WAIT_S="${HUSVETT_WAIT_S:-120}"

SJEKK=0; NOKKEL=""; PROXY=""; GJENSTAR=()
ok()   { echo "OK       $*"; }
gjor() { echo "GJØR     $*"; }
mangler() { echo "MANGLER  $*"; GJENSTAR+=("$*"); }
stopp() { echo "STOPP    $*" >&2; exit 2; }
hjelp() { sed -n '2,20p' "$DRIFT/ferdigstill.sh" | sed 's/^# \{0,1\}//'; }

while [[ $# -gt 0 ]]; do
  case "$1" in
    --sjekk) SJEKK=1 ;;
    --backup-nokkel) [[ $# -ge 2 ]] || stopp "--backup-nokkel trenger den offentlige nøkkelen (age1…)."; NOKKEL="$2"; shift ;;
    --bak-proxy) [[ $# -ge 2 && -n "$2" && "$2" != -* ]] || stopp "--bak-proxy trenger «vert» eller navnet på Docker-nettverket."; PROXY="$2"; shift ;;
    --hjelp|-h) hjelp; exit 0 ;;
    *) echo "Ukjent valg." >&2; hjelp >&2; exit 2 ;;
  esac
  shift
done
if [[ "${NOKKEL^^}" == AGE-SECRET-KEY-* ]]; then
  stopp "Det er den PRIVATE nøkkelen. Den skal aldri på serveren, og nå kan den ligge i kommandohistorikken: lag et nytt nøkkelpar og bruk linjen som begynner med age1."
fi
[[ -z "$NOKKEL" || "$NOKKEL" =~ ^age1[02-9ac-hj-np-z]{58}$ ]] || stopp "Nøkkelen ser ikke ut som en offentlig age-nøkkel (age1 og 58 tegn)."
[[ $EUID -eq 0 ]] || stopp "Kjør med sudo: sudo ./ferdigstill.sh"
for t in docker openssl ip ss getent curl awk; do command -v "$t" >/dev/null || stopp "Programmet «$t» mangler (avsnitt 3 i guiden)."; done
docker compose version >/dev/null 2>&1 || stopp "Docker Compose mangler (avsnitt 3.2 i guiden)."
docker info >/dev/null 2>&1 || stopp "Docker kjører ikke."

dc() { docker compose --env-file "$ENV_FILE" "$@"; }
# Siste verdi for en nøkkel i .env.drift (tom hvis den mangler eller er kommentert ut).
les() { [[ -f "$ENV_FILE" ]] || return 0; awk -v k="$1" 'index($0, k "=") == 1 { v = substr($0, length(k) + 2) } END { print v }' "$ENV_FILE"; }
# Setter en nøkkel: bytter linjen, eller den utkommenterte linjen, eller legger den til. Verdien går via miljøet, ikke
# kommandolinjen (som andre brukere kan se). Innholdet skrives tilbake i samme fil, så eier og rettigheter beholdes.
sett() {
  local ny
  ny="$(VERDI="$2" awk -v k="$1" '
    { linje[NR] = $0; if (index($0, k "=") == 1) aktiv = NR; else if (index($0, "# " k "=") == 1) hvile = NR }
    END { mal = aktiv ? aktiv : hvile
      for (i = 1; i <= NR; i++) print (i == mal ? k "=" ENVIRON["VERDI"] : linje[i])
      if (!mal) print k "=" ENVIRON["VERDI"] }' "$ENV_FILE")"
  printf '%s\n' "$ny" > "$ENV_FILE"
}
privat() { [[ "$1" =~ ^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.|100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.) ]]; }

# ---- 1. Miljøfilen ---------------------------------------------------------------------------------------------------
if [[ ! -f "$ENV_FILE" ]]; then
  if [[ $SJEKK -eq 1 ]]; then mangler "Miljøfilen .env.drift er ikke laget."
  else
    gjor "Lager .env.drift fra malen."
    install -m 600 env.eksempel "$ENV_FILE"
    chown --reference="$DRIFT" "$ENV_FILE"
  fi
fi
if [[ -f "$ENV_FILE" ]]; then
  [[ $SJEKK -eq 1 ]] || chmod 600 "$ENV_FILE"
  hemmelig="$(les SYNC_SECRET)"
  if [[ -n "$hemmelig" && "$hemmelig" != BYTT-MEG* ]]; then ok "SYNC_SECRET er satt."
  elif [[ $SJEKK -eq 1 ]]; then mangler "SYNC_SECRET er ikke laget."
  else sett SYNC_SECRET "$(openssl rand -hex 32)"; ok "SYNC_SECRET er laget (vises ikke). Ta vare på en kopi i passordhåndtereren."; fi
  unset hemmelig
fi
DOMENE="$(les DOMENE)"; DOMENE="${DOMENE:-husvett.no}"
[[ "$DOMENE" =~ ^[a-z0-9.-]+$ && "$DOMENE" != www.* ]] || stopp "DOMENE i .env.drift skal være uten https:// og uten www."

# ---- 2. Veien inn: egen Caddy (vei A) eller serverens webserver (vei B) ----------------------------------------------
# Vei B når docker-compose.bak-proxy*.yml er valgt i .env.drift. Webserveren og de andre tjenestene endres aldri herfra.
VERT_FIL=docker-compose.yml:docker-compose.bak-proxy.yml
DOCKER_FIL=docker-compose.yml:docker-compose.bak-proxy-docker.yml
caddy_oppe() { [[ -f "$ENV_FILE" && -n "$(dc ps -q --status running caddy 2>/dev/null)" ]]; }
# Containere som ikke er våre (id per linje), så vi kan se at ingen av dem forsvant mens vi arbeidet.
andre() { docker ps --no-trunc --format '{{.ID}}|{{.Label "com.docker.compose.project.working_dir"}}' | V="$DRIFT" awk -F'|' '$1 != "" && $2 != ENVIRON["V"] { print $1 }' | sort; }
lytter() { # Lytter noe på porten på 127.0.0.1 eller på alle adresser?
  [[ -n "$(ss -tlnH "( sport = :$1 )" | awk '{ print $4 }' | grep -E "^(127\.0\.0\.1|0\.0\.0\.0|\*|\[::\]):$1$")" ]]
}
nett_ok() { [[ "$1" =~ ^[a-zA-Z0-9][a-zA-Z0-9_.-]*$ && ! "$1" =~ ^(bridge|host|none)$ ]] && docker network inspect "$1" >/dev/null 2>&1; }

[[ -z "$PROXY" || $SJEKK -eq 0 ]] || stopp "Bruk --sjekk og --bak-proxy hver for seg."
FIL="$(les COMPOSE_FILE)"
if [[ -n "$PROXY" ]]; then
  if [[ "$PROXY" == vert ]]; then ny="$VERT_FIL"; else ny="$DOCKER_FIL"; fi
  ! caddy_oppe || stopp "Husvetts egen Caddy kjører (vei A). Stopp den først hvis du vil bytte: sudo docker compose --env-file .env.drift stop caddy"
  [[ -z "$FIL" || "$FIL" == "$ny" ]] || stopp "COMPOSE_FILE i .env.drift har en annen verdi. Rett den for hånd hvis veien skal byttes (avsnitt 5)."
  if [[ "$PROXY" == vert ]]; then
    if [[ -z "$FIL" ]]; then
      port="$(les APP_PORT)"; port="${port:-8790}"
      while lytter "$port"; do port=$((port + 1)); [[ $port -lt 8800 ]] || stopp "Ingen ledig port mellom 8790 og 8799 på 127.0.0.1. Sett APP_PORT i .env.drift."; done
      sett APP_PORT "$port"
    fi
  else
    nett_ok "$PROXY" || stopp "Docker-nettverket «$PROXY» finnes ikke eller kan ikke brukes. Bruk et eget nettverk webserveren står på (avsnitt 6D)."
    sett PROXY_NETWORK "$PROXY"
  fi
  [[ "$FIL" == "$ny" ]] || sett COMPOSE_FILE "$ny"
  FIL="$ny"
fi
case "$FIL" in
  "") VEI=A ;;
  "$VERT_FIL") VEI=B; MAL="http://127.0.0.1:$(p="$(les APP_PORT)"; echo "${p:-8790}")"; HVOR="avsnitt 6B eller 6C" ;;
  "$DOCKER_FIL")
    VEI=B; MAL="http://husvett-inngang:8787"; HVOR="avsnitt 6D"
    nett_ok "$(les PROXY_NETWORK)" || stopp "Nettverket i PROXY_NETWORK finnes ikke eller kan ikke brukes. Kjør med --bak-proxy <nettverk> (avsnitt 6D)." ;;
  *) stopp "COMPOSE_FILE i .env.drift har en verdi skriptet ikke kjenner (avsnitt 5)." ;;
esac

IP=""; [[ $VEI == B ]] || IP="$(les PUBLIC_BIND_IP)"
if [[ -n "$IP" ]]; then
  ! privat "$IP" || stopp "PUBLIC_BIND_IP er en intern adresse (f.eks. WireGuard). Den skal være serverens offentlige adresse."
  ip -4 -o addr show | awk '{ sub("/.*", "", $4); print $4 }' | grep -qxF "$IP" || stopp "Adressen i PUBLIC_BIND_IP finnes ikke på denne serveren."
  ok "PUBLIC_BIND_IP er serverens offentlige adresse."
else
  # Kildeadressen for trafikk ut på internett (bare et oppslag i rutetabellen; ingenting sendes).
  IP="$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{ for (i = 1; i < NF; i++) if ($i == "src") { print $(i + 1); exit } }')"
  if [[ $VEI == B ]]; then
    # Vi binder ingenting til adressen her; den brukes bare til å sammenligne med DNS.
    if [[ ! "$IP" =~ ^[0-9]+(\.[0-9]+){3}$ ]] || privat "$IP"; then IP=""; fi
  else
    [[ "$IP" =~ ^[0-9]+(\.[0-9]+){3}$ ]] || stopp "Fant ikke serverens offentlige IPv4-adresse. Sett PUBLIC_BIND_IP i .env.drift (avsnitt 5)."
    ! privat "$IP" || stopp "Serveren har bare en intern adresse på det offentlige nettverkskortet (NAT). Spør utvikleren (avsnitt 5)."
  fi
fi

if [[ $VEI == A ]] && ! caddy_oppe; then
  # Lytter noe annet på 80/443 på vår adresse eller på alle adresser? (En tjeneste bare på WireGuard-adressen er greit.)
  opptatt="$(ss -tlnH '( sport = :80 or sport = :443 )' | awk '{ print $4 }' | IP="$IP" awk '{ sub(/:[0-9]+$/, ""); if ($0 == ENVIRON["IP"] || $0 == "0.0.0.0" || $0 == "*" || $0 == "[::]") n++ } END { print n + 0 }')"
  if [[ "$opptatt" != 0 ]]; then
    tips=""
    while IFS='|' read -r id navn porter; do
      grep -qE ':(80|443)->' <<< "$porter" || continue
      nett=""
      for n in $(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$id"); do ! nett_ok "$n" || nett+=" $n"; done
      if [[ -n "$nett" ]]; then tips+=" Containeren «$navn» bruker dem. Kjør: sudo ./ferdigstill.sh --bak-proxy <nettverk>, med ett av disse nettverkene:$nett."
      else tips+=" Containeren «$navn» bruker dem, men står ikke på et eget Docker-nettverk (avsnitt 6D)."; fi
    done < <(docker ps --format '{{.ID}}|{{.Names}}|{{.Ports}}')
    [[ -n "$tips" ]] || tips=" Det ser ut til å være en webserver rett på serveren. Kjør: sudo ./ferdigstill.sh --bak-proxy vert"
    tekst="Noe annet bruker port 80 eller 443, så Husvett må stå bak den webserveren (vei B).$tips"
    if [[ $SJEKK -eq 1 ]]; then mangler "$tekst"; else stopp "$tekst"; fi
  fi
fi
if [[ $VEI == A && -z "$(les PUBLIC_BIND_IP)" ]]; then
  if [[ $SJEKK -eq 1 ]]; then mangler "PUBLIC_BIND_IP er ikke satt (skriptet finner adressen selv)."
  else sett PUBLIC_BIND_IP "$IP"; ok "PUBLIC_BIND_IP er satt til serverens offentlige adresse (vises ikke)."; fi
fi
[[ $VEI == A ]] || ok "Vei B: Husvett står bak serverens egen webserver og bruker ikke port 80 og 443."

# ---- 3. Appen --------------------------------------------------------------------------------------------------------
TJENESTER=(app); [[ "$FIL" != "$DOCKER_FIL" ]] || TJENESTER+=(husvett-inngang)
frisk() {
  local t id
  for t in "${TJENESTER[@]}"; do
    id="$(dc ps -q "$t" 2>/dev/null || true)"
    [[ -n "$id" && "$(docker inspect -f '{{.State.Health.Status}}' "$id" 2>/dev/null)" == healthy ]] || return 1
  done
}
if [[ -f "$ENV_FILE" ]]; then
  # Feil volum gir en stille, tom database (0B i guiden). Finnes det et annet datavolum enn det valgte, må eieren velge.
  VOLUM="$(les DATA_VOLUME)"
  if [[ -z "$VOLUM" ]]; then
    finnes="$(docker volume ls -q | grep -xE 'husvett_middag-data' || true)"
    [[ -z "$finnes" ]] || stopp "Det finnes et datavolum som heter husvett_middag-data, men DATA_VOLUME er ikke satt. Se 0B i guiden før appen startes, ellers kan den starte med tom database."
  fi
  if [[ $SJEKK -eq 0 ]]; then
    for_andre="$(andre)"
    gjor "Bygger og starter appen (noen minutter første gang)."
    dc up -d --build "${TJENESTER[@]}" || stopp "Appen kunne ikke bygges eller startes. Se meldingene over."
    for ((i = 0; i < WAIT_S; i += 3)); do if frisk; then break; fi; sleep 3; done
    borte="$(comm -23 <(printf '%s\n' "$for_andre") <(andre) | grep -c . || true)"
    if [[ "$borte" == 0 ]]; then ok "De andre containerne på serveren kjører som før."
    else mangler "$borte container(e) som ikke er våre, kjører ikke lenger. Skriptet stopper aldri andre, så undersøk hva som skjedde: sudo docker ps -a"; fi
    frisk || stopp "Appen ble ikke frisk. Se: sudo docker compose --env-file .env.drift logs ${TJENESTER[*]} --tail 30"
  fi
  if frisk; then ok "Appen kjører og er frisk."; else mangler "Appen kjører ikke."; fi
else mangler "Appen kjører ikke."; fi

# ---- 4. DNS og HTTPS -------------------------------------------------------------------------------------------------
# Vei A: Caddy startes ikke før DNS stemmer, for mislykkede forsøk hos Let's Encrypt teller mot en grense.
DNS_OK=1
for navn in "$DOMENE" "www.$DOMENE"; do
  a4="$(getent ahostsv4 "$navn" | awk '{ print $1 }' | sort -u || true)"
  a6="$(getent ahostsv6 "$navn" | awk '$1 !~ /^::ffff:/ { print $1 }' | sort -u || true)"
  if [[ -z "$a4" ]]; then mangler "DNS: $navn har ingen A-oppføring. Legg inn serverens IPv4-adresse."; DNS_OK=0
  elif [[ -z "$IP" ]]; then ok "DNS: $navn har en A-oppføring. Skriptet kan ikke se serverens offentlige adresse; kontroller selv at de er like."
  elif [[ "$a4" != "$IP" ]]; then mangler "DNS: $navn peker ikke (bare) på denne serveren. Sett A-oppføringen til serverens IPv4-adresse."; DNS_OK=0
  else ok "DNS: $navn peker på denne serveren."; fi
  if [[ -n "$a6" ]]; then
    if [[ $VEI == A ]]; then mangler "DNS: $navn har en AAAA-oppføring. Fjern den (serveren svarer bare på IPv4)."; DNS_OK=0
    elif [[ -n "$(comm -23 <(printf '%s\n' "$a6") <(ip -6 -o addr show | awk '{ sub("/.*", "", $4); print $4 }' | sort -u))" ]]; then
      mangler "DNS: $navn har en AAAA-oppføring som ikke peker på denne serveren. Fjern den."; DNS_OK=0
    fi
  fi
done
nettsted() { curl -fsS --max-time 10 "https://$DOMENE/healthz" 2>/dev/null | grep -q '"status":"ok"'; }
if [[ $VEI == A && $DNS_OK -eq 1 && $SJEKK -eq 0 ]]; then
  gjor "Starter Caddy og henter sertifikat."
  dc up -d || stopp "Caddy kunne ikke startes. Se meldingene over."
  for ((i = 0; i < WAIT_S; i += 5)); do if nettsted; then break; fi; sleep 5; done
fi
if [[ $DNS_OK -eq 1 ]] && nettsted; then ok "https://$DOMENE svarer med gyldig sertifikat."
elif [[ $VEI == B ]]; then mangler "https://$DOMENE når ikke appen ennå. Legg inn $DOMENE og www.$DOMENE i webserveren, med videresending til $MAL ($HVOR). Skriptet endrer aldri webserveren."
elif [[ $DNS_OK -eq 1 ]]; then mangler "https://$DOMENE svarer ikke herfra ennå. Prøv fra en telefon; svarer den heller ikke, se avsnitt 11 (HTTPS)."; fi

# ---- 5. Sikkerhetskopi og driftsstatus -------------------------------------------------------------------------------
ny_enhet() { # $1 = filnavn, innhold på stdin. En fil som finnes, beholdes (den kan ha egne tillegg, f.eks. rclone).
  if [[ -f "$UNIT_DIR/$1" ]]; then cat >/dev/null; else cat > "$UNIT_DIR/$1"; chmod 644 "$UNIT_DIR/$1"; gjor "Laget $1."; fi
}
har_nokkel() { [[ -f "$BACKUP_ENV" ]] && grep -q '^BACKUP_AGE_RECIPIENT=age1' "$BACKUP_ENV"; }
if [[ $SJEKK -eq 0 && -n "$NOKKEL" ]]; then
  command -v age >/dev/null || stopp "Programmet «age» mangler: sudo apt install age"
  if har_nokkel; then
    grep -qxF "BACKUP_AGE_RECIPIENT=$NOKKEL" "$BACKUP_ENV" || stopp "Det er alt satt en annen backup-nøkkel. Rett den for hånd hvis den skal byttes; gamle kopier trenger den gamle nøkkelen."
  else
    [[ ! -s "$BACKUP_ENV" ]] || stopp "Filen for backup-innstillinger finnes, men har ingen age-nøkkel. Rett den for hånd (avsnitt 9.2)."
    install -d -m 700 "$BACKUP_DEST"
    install -m 600 /dev/null "$BACKUP_ENV"
    printf 'BACKUP_AGE_RECIPIENT=%s\nBACKUP_DIR=%s\n' "$NOKKEL" "$BACKUP_DEST" > "$BACKUP_ENV"
  fi
fi
if ! har_nokkel; then
  mangler "Sikkerhetskopi er ikke satt opp. Lag nøkkelparet på PC-en (avsnitt 9.1) og kjør: sudo ./ferdigstill.sh --backup-nokkel age1…"
elif [[ $SJEKK -eq 0 ]]; then
  ny_enhet husvett-backup.service <<U
[Unit]
Description=Husvett: kryptert sikkerhetskopi av databasene (backup.sh)
Requires=docker.service
After=docker.service

[Service]
Type=oneshot
WorkingDirectory=$DRIFT
EnvironmentFile=$BACKUP_ENV
ExecStart=$DRIFT/backup.sh
U
  ny_enhet husvett-backup.timer <<'U'
[Unit]
Description=Husvett: daglig sikkerhetskopi

[Timer]
OnCalendar=*-*-* 03:17:00
RandomizedDelaySec=10min
Persistent=true

[Install]
WantedBy=timers.target
U
  ny_enhet husvett-driftstatus.service <<U
[Unit]
Description=Husvett: driftsstatus (bare lesing, driftstatus.sh)
Requires=docker.service
After=docker.service
OnFailure=husvett-driftstatus-feil.service

[Service]
Type=oneshot
WorkingDirectory=$DRIFT
ExecStart=$DRIFT/driftstatus.sh --journal
SuccessExitStatus=1
U
  ny_enhet husvett-driftstatus-feil.service <<'U'
[Unit]
Description=Husvett: driftsstatus ga FEIL (skriver en linje med prioritet «crit» til journalen)

[Service]
Type=oneshot
ExecStart=/usr/bin/systemd-cat -t husvett-driftstatus -p crit /bin/echo "FEIL i driftsstatus. Les: journalctl -u husvett-driftstatus -n 40 --no-pager"
U
  ny_enhet husvett-driftstatus.timer <<'U'
[Unit]
Description=Husvett: daglig driftsstatus

[Timer]
OnCalendar=*-*-* 07:30:00
RandomizedDelaySec=5min
Persistent=true

[Install]
WantedBy=timers.target
U
  systemctl daemon-reload
  gjor "Tar en sikkerhetskopi nå, som prøve."
  systemctl start husvett-backup.service || stopp "Sikkerhetskopien feilet. Se: sudo journalctl -u husvett-backup -n 20 --no-pager"
  systemctl enable --now husvett-backup.timer husvett-driftstatus.timer >/dev/null 2>&1 || stopp "Kunne ikke slå på de daglige jobbene (systemctl enable)."
fi
if har_nokkel; then
  if [[ -n "$(find "$BACKUP_DEST" -maxdepth 1 -name 'middag-*.sqlite.age' -size +0 -mmin -2160 2>/dev/null | head -1)" ]] && systemctl is-enabled --quiet husvett-backup.timer; then
    ok "Daglig kryptert sikkerhetskopi er på, og det finnes en fersk kopi."
  else mangler "Daglig sikkerhetskopi er ikke på, eller nyeste kopi er eldre enn 36 timer."; fi
fi

echo
if [[ ${#GJENSTAR[@]} -eq 0 ]]; then
  echo "Alt dette skriptet dekker, er på plass. Gjenstår for hånd: kopi utenfor serveren (9.4) og gjenopprettingsøvelse (9.5)."
  exit 0
fi
echo "Gjenstår (${#GJENSTAR[@]}):"; printf '  - %s\n' "${GJENSTAR[@]}"
echo "Kjør skriptet på nytt når det er gjort."
exit 1
