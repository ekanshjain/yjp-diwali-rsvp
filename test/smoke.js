// Smoke test: run with `npm test`. Uses a throwaway database.
process.env.ORGANIZER_PASSWORD = 'test-pass';
process.env.DB_PATH = require('path').join(require('os').tmpdir(), `rsvp-test-${Date.now()}.db`);
const assert = require('assert');
const app = require('../server');

const server = app.listen(0, async () => {
  const base = `http://localhost:${server.address().port}`;
  const post = (p, body, headers = {}) => fetch(base + p, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers }, body: new URLSearchParams(body) });
  try {
    assert.equal((await fetch(base + '/')).status, 200);
    assert.equal((await post('/rsvp', { name: 'Asha Shah', email: 'asha@example.com', diet: 'Jain' })).status, 200);
    assert.equal((await post('/rsvp', { name: '=HYPERLINK("x")', email: 'b@example.com', diet: 'Vegan' })).status, 200);
    assert.equal((await post('/rsvp', { name: 'Bad', email: 'nope', diet: 'Meat' })).status, 400);
    // Same email updates instead of duplicating
    await post('/rsvp', { name: 'Asha Shah', email: 'ASHA@example.com', diet: 'Vegan' });

    // Organizer view is protected
    const r1 = await fetch(base + '/organizer', { redirect: 'manual' });
    assert.equal(r1.status, 302);
    assert.equal((await fetch(base + '/organizer/rsvps.csv', { redirect: 'manual' })).status, 302);
    assert.equal((await post('/organizer/login', { password: 'wrong' })).status, 401);

    const login = await post('/organizer/login', { password: 'test-pass' });
    assert.equal(login.status, 302);
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const view = await fetch(base + '/organizer', { headers: { cookie } });
    const html = await view.text();
    assert.ok(html.includes('<strong>2</strong> guests'), 'shows 2 guests');
    assert.ok(!html.includes('<script'), 'no injected markup');

    const csv = await (await fetch(base + '/organizer/rsvps.csv', { headers: { cookie } })).text();
    assert.ok(csv.includes('"Asha Shah","asha@example.com","Vegan"'));
    assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`), 'formula neutralised');
    console.log('All smoke tests passed.');
  } catch (e) {
    console.error(e); process.exitCode = 1;
  } finally { server.close(); }
});
