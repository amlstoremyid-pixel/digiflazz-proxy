const http = require("http");
const https = require("https");

const PORT = process.env.PORT || 3000;
const SECRET = process.env.PROXY_SECRET || "";

const DIGIFLAZZ_BASE = "https://api.digiflazz.com/v1";

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Proxy-Secret",
  });
  res.end(body);
}

function forwardToDigiflazz(path, body, callback) {
  const data = JSON.stringify(body);
  const options = {
    hostname: "api.digiflazz.com",
    port: 443,
    path: "/v1" + path,
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength(data),
    },
  };

  const req = https.request(options, (res) => {
    let raw = "";
    res.on("data", (chunk) => (raw += chunk));
    res.on("end", () => {
      try {
        callback(null, JSON.parse(raw));
      } catch (e) {
        callback(new Error("Invalid JSON from Digiflazz: " + raw));
      }
    });
  });

  req.on("error", callback);
  req.write(data);
  req.end();
}

const server = http.createServer((req, res) => {
  // Handle CORS preflight
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, X-Proxy-Secret",
    });
    return res.end();
  }

  // Health check
  if (req.method === "GET" && req.url === "/health") {
    return sendJson(res, 200, { status: "ok", service: "digiflazz-proxy" });
  }

  // IP check — tampilkan IP publik Railway (IP yang terlihat oleh Digiflazz)
  if (req.method === "GET" && req.url === "/myip") {
    https.get("https://api.ipify.org?format=json", (ipRes) => {
      let raw = "";
      ipRes.on("data", (chunk) => (raw += chunk));
      ipRes.on("end", () => {
        try { sendJson(res, 200, { railway_ip: JSON.parse(raw).ip }); }
        catch(e) { sendJson(res, 200, { railway_ip: raw }); }
      });
    }).on("error", (e) => sendJson(res, 200, { error: e.message }));
    return;
  }

  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed" });
  }

  // Validasi secret key (proteksi agar tidak dipakai orang lain)
  const reqSecret = req.headers["x-proxy-secret"] || "";
  if (SECRET && reqSecret !== SECRET) {
    return sendJson(res, 403, { error: "Unauthorized" });
  }

  // Mapping route
  const allowed = ["/price-list", "/transaction", "/cek-saldo"];
  const digiPath = req.url === "/" ? "/transaction" : req.url;

  if (!allowed.includes(digiPath)) {
    return sendJson(res, 404, { error: "Route not found: " + digiPath });
  }

  // Baca body
  let body = "";
  req.on("data", (chunk) => (body += chunk));
  req.on("end", () => {
    let parsed;
    try {
      parsed = JSON.parse(body);
    } catch (e) {
      return sendJson(res, 400, { error: "Invalid JSON body" });
    }

    forwardToDigiflazz(digiPath, parsed, (err, result) => {
      if (err) {
        return sendJson(res, 502, { error: err.message });
      }
      sendJson(res, 200, result);
    });
  });
});

server.listen(PORT, () => {
  console.log("Digiflazz proxy running on port " + PORT);
});
