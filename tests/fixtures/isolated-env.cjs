// Run only at the entry point of a disposable child process. In particular,
// DATABASE_URL would otherwise bypass its temporary DB_PATH entirely.
module.exports = function isolateEnvironment(extras = []) {
    const keep = new Set([
        'PATH', 'HOME', 'TMPDIR', 'TEMP', 'TMP', 'SystemRoot', 'WINDIR',
        'LANG', 'LC_ALL', 'TZ', ...extras
    ].map(key => key.toUpperCase()));
    for (const key of Object.keys(process.env)) {
        if (!keep.has(key.toUpperCase())) delete process.env[key];
    }
};
