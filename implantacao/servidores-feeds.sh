#!/usr/bin/env bash
# Sobe, em uma máquina descartável do GitHub Actions, os servidores usados por conferir-feeds.js
set -euo pipefail
p=/tmp/feeds; mkdir -p "$p"; cd "$p"; umask 077; echo "Aa1-$(openssl rand -hex 12)" > senha; senha=$(cat senha)
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=CA de teste" -keyout ca.key -out ca.pem 2>/dev/null
openssl req -newkey rsa:2048 -nodes -subj "/CN=localhost" -keyout s.key -out s.csr 2>/dev/null
openssl x509 -req -in s.csr -CA ca.pem -CAkey ca.key -CAcreateserial -days 2 -extfile <(echo "subjectAltName=DNS:localhost") -out s.pem 2>/dev/null
# cada servidor roda com um usuário próprio e exige ser o dono da chave
for d in pg:70 my:999 ms:10001 dc:1000; do n=${d%:*}; mkdir -p "$n"; cp ca.pem s.pem s.key "$n/"; sudo chown -R "${d#*:}" "$n"; sudo chmod 755 "$n"; sudo chmod 644 "$n"/*.pem; done
printf '[network]\ntlscert = /tls/s.pem\ntlskey = /tls/s.key\ntlsprotocols = 1.2\nforceencryption = 1\n' > mssql.conf; chmod 644 mssql.conf; chmod 755 "$p"
docker run -d --name pg -p 5433:5432 -v "$p/pg:/tls:ro" -e POSTGRES_PASSWORD="$senha" postgres:18-alpine -c ssl=on -c ssl_cert_file=/tls/s.pem -c ssl_key_file=/tls/s.key &
docker run -d --name my -p 3307:3306 -v "$p/my:/tls:ro" -e MYSQL_ROOT_PASSWORD="$senha" mysql:8.4 --ssl-ca=/tls/ca.pem --ssl-cert=/tls/s.pem --ssl-key=/tls/s.key --require-secure-transport=ON &
docker run -d --name ms -p 1434:1433 -v "$p/ms:/tls:ro" -v "$p/mssql.conf:/var/opt/mssql/mssql.conf:ro" -e ACCEPT_EULA=Y -e MSSQL_PID=Developer -e MSSQL_SA_PASSWORD="$senha" mcr.microsoft.com/mssql/server:2022-latest &
docker run -d --name ora -p 1522:1521 -e ORACLE_PASSWORD="$senha" gvenzl/oracle-free:23-slim-faststart &
docker run -d --name dc -p 31993:31993 -p 31143:31143 -v "$p/dc/s.pem:/etc/dovecot/ssl/tls.crt:ro" -v "$p/dc/s.key:/etc/dovecot/ssl/tls.key:ro" -e USER_PASSWORD="$senha" dovecot/dovecot:2.4.1 &
sudo apt-get update -qq; sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq vsftpd openssh-server > /dev/null
sudo useradd -m -s /bin/bash leitor; echo "leitor:$senha" | sudo chpasswd
ssh-keygen -q -t ed25519 -N '' -f chave; ssh-keygen -q -t ed25519 -N '' -f servidor; ssh-keygen -lf servidor.pub | awk '{print $2}' > impressao
sudo install -d -o leitor -g leitor -m 700 /home/leitor/.ssh; sudo install -o leitor -g leitor -m 600 chave.pub /home/leitor/.ssh/authorized_keys
sudo -u leitor mkdir /home/leitor/entrada /home/leitor/lidos; printf 'id;nome\n1;Um\n' | sudo -u leitor tee /home/leitor/entrada/a.csv > /dev/null; printf 'id;nome\n2;Dois\n' | sudo -u leitor tee /home/leitor/entrada/b.csv > /dev/null
printf '%s\n' 'Port 2222' "HostKey $p/servidor" 'PasswordAuthentication yes' 'UsePAM yes' 'Subsystem sftp internal-sftp' "PidFile $p/sshd.pid" > sshd.conf
sudo chown root servidor; sudo mkdir -p /run/sshd; sudo /usr/sbin/sshd -f "$p/sshd.conf"
# a reutilização de sessão TLS exigida pelo vsftpd fica ligada, como vem de fábrica
printf '%s\n' listen=YES listen_ipv6=NO listen_port=2121 anonymous_enable=NO local_enable=YES write_enable=YES pam_service_name=vsftpd ssl_enable=YES force_local_logins_ssl=YES force_local_data_ssl=YES "rsa_cert_file=$p/s.pem" "rsa_private_key_file=$p/s.key" pasv_min_port=40000 pasv_max_port=40050 > vsftpd.conf
sudo systemctl stop vsftpd || true; sudo chown root vsftpd.conf; sudo sh -c "nohup vsftpd $p/vsftpd.conf > $p/vsftpd.log 2>&1 &"
wait
