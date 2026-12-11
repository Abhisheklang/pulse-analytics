// Local sinks for API suites: webhook deliveries, an S3-style PUT target,
// BigQuery token/upload/job endpoints and a minimal SMTP server. Nothing
// leaves this machine. Run standalone with: node tests/sinks.mjs
import { createServer } from "http";
import net from "net";
import { pathToFileURL } from "url";

export function startSinks({ httpPort = 4010, smtpPort = 4025 } = {}) {
  const state = {
    deliveries: [],
    s3Puts: [],
    bigQuery: { tokenRequests: [], uploads: [], polls: 0 },
    emails: [],
  };
  const http = createServer((req, res) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString("utf8");
      const url = new URL(req.url, "http://127.0.0.1");
      const json = (status, data) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(data));
      };
      if (url.pathname === "/hook") {
        state.deliveries.push({ headers: req.headers, body });
        return json(200, { ok: true });
      }
      if (url.pathname === "/health") return json(200, { ok: true });
      if (url.pathname === "/health-down") return json(503, { ok: false });
      if (url.pathname === "/redirect-health") {
        res.writeHead(302, { location: "/health" });
        return res.end("");
      }
      if (url.pathname === "/big") {
        res.writeHead(200, { "content-type": "text/html" });
        return res.end("x".repeat(5 * 1024 * 1024));
      }
      if (url.pathname === "/token") {
        state.bigQuery.tokenRequests.push({ headers: req.headers, body });
        return json(200, { access_token: "sink-access-token", expires_in: 3600 });
      }
      if (url.pathname.startsWith("/upload/bigquery/")) {
        state.bigQuery.uploads.push({ headers: req.headers, body, url: req.url });
        return json(200, {
          jobReference: { projectId: "sink-project", jobId: "sink-job-1", location: "US" },
          status: { state: "RUNNING" },
        });
      }
      if (url.pathname.startsWith("/bigquery/v2/projects/")) {
        state.bigQuery.polls += 1;
        return json(200, {
          jobReference: { projectId: "sink-project", jobId: "sink-job-1", location: "US" },
          status: { state: "DONE" },
        });
      }
      if (req.method === "PUT") {
        // S3-style target: /<bucket>/<key>
        if (url.pathname.startsWith("/refuse-bucket/")) {
          res.writeHead(403, { "content-type": "application/xml" });
          return res.end("<Error><Code>AccessDenied</Code></Error>");
        }
        state.s3Puts.push({ path: url.pathname, headers: req.headers, body });
        res.writeHead(200, { etag: '"sink-etag"' });
        return res.end("");
      }
      return json(404, { error: "unknown sink path" });
    });
  });
  const smtp = net.createServer((socket) => {
    socket.write("220 sink ESMTP\r\n");
    let buffer = "";
    let inData = false;
    let message = "";
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      for (;;) {
        if (inData) {
          const end = buffer.indexOf("\r\n.\r\n");
          if (end === -1) return;
          message += buffer.slice(0, end);
          buffer = buffer.slice(end + 5);
          inData = false;
          state.emails.push(message);
          message = "";
          socket.write("250 queued\r\n");
          continue;
        }
        const lineEnd = buffer.indexOf("\r\n");
        if (lineEnd === -1) return;
        const line = buffer.slice(0, lineEnd);
        buffer = buffer.slice(lineEnd + 2);
        const command = line.split(" ")[0].toUpperCase();
        if (command === "EHLO" || command === "HELO") socket.write("250 sink\r\n");
        else if (command === "MAIL" || command === "RCPT" || command === "RSET") socket.write("250 ok\r\n");
        else if (command === "DATA") { inData = true; socket.write("354 go ahead\r\n"); }
        else if (command === "QUIT") { socket.write("221 bye\r\n"); socket.end(); }
        else socket.write("250 ok\r\n");
      }
    });
  });
  return new Promise((resolve) => {
    http.listen(httpPort, "127.0.0.1", () => {
      smtp.listen(smtpPort, "127.0.0.1", () => {
        resolve({
          state,
          close: () => { http.close(); smtp.close(); },
        });
      });
    });
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await startSinks();
  console.log("sinks listening on 4010 (http) and 4025 (smtp)");
}
