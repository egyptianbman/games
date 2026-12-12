# Vibes — static family game portal served by nginx.
# Repo root IS the web root; site files are copied below (see .dockerignore
# for what stays out of the build context).
FROM nginx:1.27-alpine

COPY nginx.conf /etc/nginx/conf.d/default.conf

COPY index.html /usr/share/nginx/html/index.html
COPY assets/ /usr/share/nginx/html/assets/
COPY games/ /usr/share/nginx/html/games/

EXPOSE 80

# nginx:alpine ships busybox wget; /healthz is served by nginx.conf.
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD wget -qO- http://127.0.0.1/healthz || exit 1
