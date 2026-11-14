# Garage com shell. A imagem oficial e FROM scratch, so com o binario, e a
# subida (no docker-compose.yml) precisa do sh para gerar os segredos e dar a
# permissao de criar bucket. O binario e o oficial, na versao fixa abaixo.
FROM alpine:3.22
COPY --from=dxflrs/garage:v2.5.0 /garage /usr/local/bin/garage
