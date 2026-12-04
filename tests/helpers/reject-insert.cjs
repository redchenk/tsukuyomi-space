// Install a real failing database trigger for atomicity tests. Each test owns its database.
function rejectInsert(db, name, table, condition, message) {
    for (const id of [name,table]) if (!/^[a-z_]+$/.test(id)) throw new Error('Invalid fixture identifier');
    const literal = "'" + message.replace(/'/g,"''") + "'";
    const when = condition ? ' WHEN (' + condition + ')' : '';
    if (db.dialect === 'postgres') {
        db.query('CREATE FUNCTION '+name+'_fn() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION USING MESSAGE='+literal+'; END; $$');
        db.query('CREATE TRIGGER '+name+' BEFORE INSERT ON '+table+' FOR EACH ROW'+when+' EXECUTE FUNCTION '+name+'_fn()');
        return () => db.query('DROP TRIGGER '+name+' ON '+table+'; DROP FUNCTION '+name+'_fn()');
    }
    db.exec('CREATE TEMP TRIGGER '+name+' BEFORE INSERT ON '+table+when+' BEGIN SELECT RAISE(ABORT,'+literal+'); END');
    return () => db.exec('DROP TRIGGER '+name);
}
module.exports = {rejectInsert};
