#!/bin/sh
# Write the browser's config from the container's environment, then serve.
#
# Both addresses are paths on the app's own origin by default, so the page follows whatever hostname it
# is served from and the session cookie goes with every request.
set -eu

cat > /usr/share/nginx/html/config.js <<EOF
window.__COLLABBOARD__ = {
  roomUrl: "${ROOM_URL:-/room}",
  signalUrl: "${SIGNAL_URL:-/signal}"
};
EOF

exec nginx -g "daemon off;"
