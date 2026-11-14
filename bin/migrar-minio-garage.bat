@echo off
setlocal
set "BASE=%~dp0"
set "BASE=%BASE:~0,-1%"

rem Copia os anexos do MinIO (volume conversa-minio) para o Garage, que tomou
rem o lugar dele no docker-compose.yml. Rode depois de atualizar o repositorio,
rem antes ou depois de subir com o producao.bat ou o desenvolvimento.bat.
rem
rem Sobe o Garage, liga o MinIO antigo num container temporario (so na rede do
rem Docker, sem porta publicada), copia o bucket do parametro s3_bucket com o
rem mc mirror e confere com o mc diff: todo objeto do MinIO precisa estar no
rem Garage com o mesmo tamanho (o que so existe no Garage, enviado depois da
rem troca, nao conta).
rem Pode rodar de novo: o mirror pula o que ja foi copiado e traz so o que
rem faltou. No fim, o volume conversa-minio so e apagado depois de Enter:
rem confira os anexos no app antes, ou feche a janela para manter o volume.
rem
rem Banco diferente do padrao: set CONVERSA_DATABASE=nome antes de rodar.

set "COMPOSE=%BASE%\..\docker-compose.yml"
set "REDE=conversa_default"
set "TEMPORARIO=conversa-minio-migracao"
if not defined CONVERSA_DATABASE set "CONVERSA_DATABASE=conversa"

docker info >nul 2>&1 || (echo O Docker nao esta no ar. & goto :erro)
docker volume inspect conversa-minio >nul 2>&1 || (echo O volume conversa-minio nao existe: nada a migrar. & pause & exit /b 0)

echo Subindo o PostgreSQL e o Garage...
docker compose -f "%COMPOSE%" up -d --build --wait postgres garage || goto :erro

set "BUCKET="
for /f "usebackq delims=" %%b in (`docker exec postgres psql -U postgres -d %CONVERSA_DATABASE% -tAc "select valor from parametros where nome = 's3_bucket'"`) do set "BUCKET=%%b"
if not defined BUCKET (echo Parametro s3_bucket nao encontrado no banco %CONVERSA_DATABASE%. & goto :erro)
echo Bucket: %BUCKET%

rem O MinIO do compose antigo, se ainda existir, usa o mesmo volume
docker rm -f minio >nul 2>&1
docker rm -f %TEMPORARIO% >nul 2>&1
echo Ligando o MinIO antigo...
docker run -d --name %TEMPORARIO% --network %REDE% -v conversa-minio:/data -v conversa-dados:/dados:ro --entrypoint /bin/sh quay.io/minio/minio -c "export MINIO_ROOT_USER=$(cat /dados/minio-usuario) MINIO_ROOT_PASSWORD=$(cat /dados/minio-senha); exec minio server /data" >nul || goto :erro

set /a ESPERA=0
:esperar
docker exec %TEMPORARIO% mc ready local >nul 2>&1 && goto :pronto
set /a ESPERA+=1
if %ESPERA% geq 60 (echo O MinIO antigo nao ficou pronto em 60 segundos. & goto :falhou)
ping -n 2 127.0.0.1 >nul
goto :esperar
:pronto

echo Copiando...
rem O mc vem na propria imagem do MinIO
docker exec %TEMPORARIO% sh -c "set -e; mc alias set antigo http://127.0.0.1:9000 $(cat /dados/minio-usuario) $(cat /dados/minio-senha) >/dev/null; mc alias set novo http://garage:3900 $(cat /dados/garage-chave) $(cat /dados/garage-segredo) --path on >/dev/null; mc mb --ignore-existing novo/%BUCKET% >/dev/null; mc mirror --overwrite antigo/%BUCKET% novo/%BUCKET%; printf 'MinIO:  '; mc du antigo/%BUCKET%; printf 'Garage: '; mc du novo/%BUCKET%; mc diff antigo/%BUCKET% novo/%BUCKET% > /tmp/diferencas; ok=1; while read -r sinal resto; do [ $sinal = '>' ] && continue; echo Nao confere: $sinal $resto; ok=0; done < /tmp/diferencas; [ $ok = 1 ]" || goto :falhou

docker rm -f %TEMPORARIO% >nul 2>&1
echo.
echo Pronto: os anexos estao no Garage.
echo.
echo Agora o volume conversa-minio, com os anexos do MinIO, pode ser apagado.
echo Antes, confira alguns anexos no app. Apagado, ele nao volta.
echo.
echo Pressione Enter para apagar o volume conversa-minio e continuar,
echo ou feche esta janela para manter o volume.
set /p "CONTINUAR="
docker volume rm conversa-minio >nul || (echo Nao foi possivel apagar o volume conversa-minio: confira a mensagem acima. & pause & exit /b 1)
echo Volume conversa-minio apagado.
pause
exit /b 0

:falhou
docker rm -f %TEMPORARIO% >nul 2>&1
:erro
echo.
echo Falhou: nada foi apagado, e o volume conversa-minio continua como estava.
echo Confira a mensagem acima e rode de novo.
pause
exit /b 1
