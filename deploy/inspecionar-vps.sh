#!/usr/bin/env bash
# SÓ LEITURA: mostra o que já roda na VPS antes de instalar a UNI STORE.
#   curl -fsSL https://raw.githubusercontent.com/alexanderdebrito/uni-store/rk/charming-ptolemy-ztxvkn/deploy/inspecionar-vps.sh | bash
t() { echo; echo "===== $* ====="; }
t "Sistema";            hostname -f; . /etc/os-release && echo "$PRETTY_NAME"; uptime
t "Disco";              df -h / /var/lib/docker 2>/dev/null
t "Memória";            free -h
t "Portas escutando";   ss -ltnp
t "Docker";             docker --version 2>&1; docker compose version 2>&1
t "Containers";         docker ps -a --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}\t{{.Ports}}' 2>&1
t "Projetos compose";   docker compose ls -a 2>&1
t "Volumes";            docker volume ls 2>&1
t "Uso do Docker";      docker system df 2>&1
t "Serviços web";       systemctl list-units --type=service --state=running --no-pager | grep -Ei 'nginx|apache|httpd|caddy|traefik|haproxy|docker|postgres|mysql' 
t "nginx sites";        ls -l /etc/nginx/sites-enabled /etc/nginx/conf.d 2>&1
t "Firewall";           ufw status 2>&1 | head -20
t "/opt";               ls -la /opt
