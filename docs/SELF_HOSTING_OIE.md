# Guía de instalación propia — VisualMania OIE Nivel Inicial

VisualMania OIE Nivel Inicial es una aplicación web **100 % estática** (sin servidor backend, sin base de datos, sin llamadas a IA ni dependencias externas en ejecución). Todo el trazador C++, el juez local de contraejemplos y los 13 temas con 81 ejercicios se ejecutan en el navegador del alumno.

---

## 1. Compilar la edición OIE (sin descargar Pyodide)

Requisitos en la máquina de compilación: **Node.js 22+** y **npm**.

```bash
git clone https://github.com/undht/VisualMania.git
cd VisualMania
npm ci
npm run build:oie
```

La carpeta resultante `dist/` ocupa ~1–2 MB (sin archivos de Pyodide ni Python) y puede servirse tanto en la raíz (`/`) como en cualquier subruta (por ejemplo `/oie-inicial/`).

### Opcional: configurar o ocultar el enlace a "VisualMania completo"

Por defecto la barra superior y el pie muestran un enlace a `https://visualmania.visualmania.workers.dev`.

* **Apuntar a otro servidor propio:**
  ```bash
  VITE_STANDARD_URL="https://visualmania.tu-institucion.es" npm run build:oie
  ```
* **Ocultar el enlace externo (aulas cerradas / intranet sin salida a Internet):**
  ```bash
  VITE_STANDARD_URL=none npm run build:oie
  ```

---

## 2. Configuración de Nginx (raíz o subruta)

Sube el contenido de `dist/` al servidor (por ejemplo a `/var/www/visualmania-oie`) y añade este bloque dentro de tu `server { ... }`. Si lo sirves en una subruta como `/oie-inicial/`, cambia los prefijos `/` por `/oie-inicial/` y usa `alias /var/www/visualmania-oie/;`.

```nginx
server {
    listen 443 ssl http2;
    server_name oie-inicial.tu-institucion.es;

    root /var/www/visualmania-oie;
    index index.html;

    # Cabeceras base de seguridad
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "no-referrer" always;
    add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=()" always;

    # Documento principal (sin caché para que cada actualización cargue los chunks nuevos)
    location = / {
        try_files /index.html =404;
        add_header Cache-Control "no-cache" always;
        add_header X-Frame-Options "DENY" always;
        add_header X-Content-Type-Options "nosniff" always;
        add_header Referrer-Policy "no-referrer" always;
        add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; worker-src 'self' blob:; frame-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" always;
    }

    location = /index.html {
        add_header Cache-Control "no-cache" always;
        add_header X-Frame-Options "DENY" always;
        add_header X-Content-Type-Options "nosniff" always;
        add_header Referrer-Policy "no-referrer" always;
        add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; worker-src 'self' blob:; frame-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" always;
    }

    # Service Worker (sin caché para actualizar offline correctamente)
    location = /sw.js {
        add_header Cache-Control "no-cache" always;
        add_header X-Content-Type-Options "nosniff" always;
        add_header Content-Security-Policy "default-src 'none'; script-src 'self'; connect-src 'self'" always;
    }

    # Web Workers de C++ / exportación: red totalmente bloqueada (connect-src 'none')
    location ~ ^/assets/(cppTrace|gifExport|pyFastTrace)\.worker-.*\.js$ {
        add_header Cache-Control "public, max-age=31536000, immutable" always;
        add_header X-Content-Type-Options "nosniff" always;
        add_header Content-Security-Policy "default-src 'none'; script-src 'self'; connect-src 'none'; worker-src 'none'" always;
    }

    # Resto de recursos con hash inmutable de Vite
    location /assets/ {
        add_header Cache-Control "public, max-age=31536000, immutable" always;
        add_header X-Content-Type-Options "nosniff" always;
    }

    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

---

## 3. Configuración de Apache (`.htaccess`)

Si usas Apache (con `mod_headers` y `mod_rewrite` activos), copia el contenido de `dist/` al directorio web y crea un `.htaccess` dentro de esa misma carpeta:

```apache
<IfModule mod_headers.c>
  Header always set X-Content-Type-Options "nosniff"
  Header always set Referrer-Policy "no-referrer"
  Header always set Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=()"

  <FilesMatch "^(index\.html)?$">
    Header always set Cache-Control "no-cache"
    Header always set X-Frame-Options "DENY"
    Header always set Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; worker-src 'self' blob:; frame-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
  </FilesMatch>

  <Files "sw.js">
    Header always set Cache-Control "no-cache"
    Header always set Content-Security-Policy "default-src 'none'; script-src 'self'; connect-src 'self'"
  </Files>

  <FilesMatch "^(cppTrace|gifExport|pyFastTrace)\.worker-.*\.js$">
    Header always set Cache-Control "public, max-age=31536000, immutable"
    Header always set Content-Security-Policy "default-src 'none'; script-src 'self'; connect-src 'none'; worker-src 'none'"
  </FilesMatch>
</IfModule>

<IfModule mod_expires.c>
  ExpiresActive On
  ExpiresByType application/javascript "access plus 1 year"
  ExpiresByType text/css "access plus 1 year"
</IfModule>
```

---

## 4. Verificación tras el despliegue

1. Comprueba las cabeceras HTTP desde consola:
   ```bash
   curl -sI https://tu-dominio/ | grep -iE 'content-security-policy|x-frame|cache-control|nosniff'
   curl -sI https://tu-dominio/sw.js | grep -iE 'content-security-policy|cache-control'
   ```
2. Abre la URL en una ventana de incógnito y verifica:
   * Aparece **VisualMania · OIE Inicial · C++** con la pestaña *Lección y Sintaxis*, los 13 temas y la mascota en la esquina inferior derecha.
   * Al pulsar **Ejecutar**, la traza C++ avanza paso a paso sin errores en la consola del navegador.
   * En la pestaña **Practicar**, **Comprobar pruebas locales** y **Buscar contraejemplo** funcionan sin conexión externa.
   * El progreso de ejercicios y borradores se guarda únicamente en el `localStorage` local del navegador del alumno (`visualmania_oie_v1`).
