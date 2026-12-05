# syntax=docker/dockerfile:1
# Static site: the repo currently contains only README.md, so serve it as an HTML page via nginx.
FROM nginx:1.27-alpine
COPY README.md /tmp/README.md
RUN TITLE="$(head -1 /tmp/README.md | sed 's/^#* *//')" \
 && { printf '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>%s</title></head>\n<body><main>\n' "$TITLE"; \
      sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g' \
          -e 's/^### *\(.*\)/<h3>\1<\/h3>/' -e 's/^## *\(.*\)/<h2>\1<\/h2>/' -e 's/^# *\(.*\)/<h1>\1<\/h1>/' \
          -e '/^<h[1-3]>/!{/^$/!s/.*/<p>&<\/p>/}' /tmp/README.md; \
      printf '</main></body></html>\n'; } > /usr/share/nginx/html/index.html \
 && rm /tmp/README.md
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
