import pg from 'pg';
const { Client } = pg;
const original = Client.prototype.query;
// Used only by profile-page-loads.mjs in its isolated child process.
Client.prototype.query = function (...args) {
  const started = performance.now();
  const sql = typeof args[0] === 'string' ? args[0] : args[0]?.text || '';
  const category = /jsonb_build_object/.test(sql) && /tm_task/.test(sql) ? 'snapshot' : /tm_password_setup/.test(sql) ? 'password-setup' : /session/.test(sql) ? 'session' : /tm_platform_admin|tm_membership/.test(sql) ? 'access' : /^(BEGIN|COMMIT|ROLLBACK)/i.test(sql.trim()) ? 'transaction' : 'data';
  const done = () => process.stdout.write('PAGE_LOAD_SQL ' + JSON.stringify({ category, ms: Math.round(performance.now() - started) }) + '\n');
  const callback = args.at(-1);
  if (typeof callback === 'function') args[args.length - 1] = function (...values) { done(); return callback.apply(this, values); };
  const result = original.apply(this, args);
  if (typeof callback !== 'function' && result?.then) result.then(done, done);
  return result;
};
