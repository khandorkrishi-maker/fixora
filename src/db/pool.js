const dns = require("dns");
const { Pool } = require("pg");

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL environment variable is required.");
}

// Fallback to public DNS (8.8.8.8 / 1.1.1.1) if the local OS DNS fails to resolve Neon hosts
const originalLookup = dns.lookup.bind(dns);
const fallbackResolver = new dns.Resolver();
fallbackResolver.setServers(["8.8.8.8", "1.1.1.1"]);

dns.lookup = function lookupWithFallback(hostname, options, callback) {
  if (typeof options === "function") {
    callback = options;
    options = {};
  }
  const opts = typeof options === "number" ? { family: options } : options || {};

  originalLookup(hostname, options, (err, address, family) => {
    if (!err || err.code !== "ENOTFOUND" || !String(hostname).endsWith(".neon.tech")) {
      return callback(err, address, family);
    }

    fallbackResolver.resolve4(hostname, (rErr, addresses) => {
      if (rErr || !addresses || addresses.length === 0) {
        return callback(err, address, family);
      }
      if (opts.all) {
        return callback(
          null,
          addresses.map((ip) => ({ address: ip, family: 4 }))
        );
      }
      return callback(null, addresses[0], 4);
    });
  });
};

const isLocal =
  process.env.DATABASE_URL.includes("localhost") ||
  process.env.DATABASE_URL.includes("127.0.0.1");

const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: isLocal ? false : { rejectUnauthorized: false },
  max: isServerless ? 3 : 10,
  idleTimeoutMillis: isServerless ? 10000 : 30000,
  connectionTimeoutMillis: 20000,
  statement_timeout: 15000,
  query_timeout: 15000,
  keepAlive: !isServerless,
  keepAliveInitialDelayMillis: 10000
});

pool.on("error", (err) => {
  console.error(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      level: "error",
      event: "pg_pool_idle_error",
      code: err && err.code,
      message: err && err.message
    })
  );
});

module.exports = pool;
