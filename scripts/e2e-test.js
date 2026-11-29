#!/usr/bin/env node
// Teste de ponta a ponta das funcionalidades pelo gateway: segurança, conta, alunos, portal, chamada por QR,
// notificações, relatórios, calendário e importação. Requer o ambiente no ar, o Mailpit e os dados de
// demonstração (node scripts/seed-demo.js). Lê ADMIN_EMAIL/ADMIN_PASSWORD do ambiente ou do .env da raiz.
// Cria registros de teste (contas e-mail e2e-*, documentos e uma chamada por execução, numa data ainda sem frequência)
// e não os remove: use só em ambiente local ou de CI. Pode ser executado várias vezes no mesmo banco.
const fs = require('node:fs');
const path = require('node:path');

const BASE = process.env.BASE_URL || 'http://localhost:8080';
const MAIL = process.env.MAILPIT_URL || 'http://localhost:8025';

function adminCredentials() {
    const env = {};
    try {
        for (const line of fs.readFileSync(path.join(__dirname, '..', '.env'), 'utf8').split(/\r?\n/)) {
            const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
            if (match) env[match[1]] = match[2].replace(/^['"]|['"]$/g, '');
        }
    } catch {
        // Sem .env: usa o ambiente ou os padrões do docker-compose.
    }
    return {
        email: process.env.ADMIN_EMAIL || env.ADMIN_EMAIL || 'admin@distrischool.com',
        password: process.env.ADMIN_PASSWORD || env.ADMIN_PASSWORD || 'admin123'
    };
}
const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function check(name, ok, detail = '') { results.push([ok ? 'PASS' : 'FAIL', name, detail]); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`); }

async function call(method, path, { token, body, raw } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  let payload = body;
  if (body && !(body instanceof FormData)) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(BASE + path, { method, headers, body: payload, redirect: 'manual' });
  if (raw) return { status: res.status, headers: res.headers, buf: Buffer.from(await res.arrayBuffer()) };
  const text = await res.text();
  let data; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data, headers: res.headers };
}
// O gateway limita os logins por minuto: num 429, espera a janela liberar (Retry-After) e tenta de novo.
async function login(email, password) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await call('POST', '/api/auth/login', { body: { email, password } });
    if (res.status !== 429) return res.data?.token;
    const wait = Math.min(Number(res.headers.get('retry-after')) || 60, 65);
    console.log(`(limite de login atingido; aguardando ${wait}s)`);
    await sleep(wait * 1000);
  }
  return undefined;
}
const payload = (t) => JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString());

async function mailTo(address, subjectPart, tries = 20) {
  for (let i = 0; i < tries; i++) {
    const list = await (await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent('to:' + address)}`)).json();
    const msg = (list.messages || []).find((m) => !subjectPart || m.Subject.includes(subjectPart));
    if (msg) return (await (await fetch(`${MAIL}/api/v1/message/${msg.ID}`)).json());
    await sleep(500);
  }
  return null;
}
const tokenFrom = (mail) => /token=([A-Za-z0-9_-]+)/.exec(mail?.Text || '')?.[1];

(async () => {
  const run = Date.now();
  const { email: adminEmail, password: adminPassword } = adminCredentials();
  const admin = await login(adminEmail, adminPassword);
  if (!admin) { console.error('FAIL  login administrativo (o ambiente está no ar e o .env confere?)'); process.exit(1); }

  // Gateway: cabeçalhos de segurança (helmet)
  const health = await fetch(`${BASE}/health`);
  check('X-Content-Type-Options: nosniff', health.headers.get('x-content-type-options') === 'nosniff');
  check('sem X-Powered-By', health.headers.get('x-powered-by') === null);
  check('X-Frame-Options presente', Boolean(health.headers.get('x-frame-options')), health.headers.get('x-frame-options'));
  check('Strict-Transport-Security presente', Boolean(health.headers.get('strict-transport-security')));

  check('admin token traz email e email_verified', payload(admin).email && payload(admin).email_verified === true);

  // Cadastro público + verificação + recuperação de senha
  const email = `e2e-${run}@example.com`;
  const reg = await call('POST', '/api/auth/register', { body: { name: 'E2E', email, password: 'senha123', accept_privacy_policy: true } });
  check('cadastro público', reg.status === 201, String(reg.status));
  let tok = await login(email, 'senha123');
  check('login sem e-mail verificado é permitido e marcado false', payload(tok).email_verified === false);
  const vmail = await mailTo(email, '');
  const vtoken = tokenFrom(vmail);
  check('e-mail de verificação chega no Mailpit', Boolean(vtoken), vmail?.Subject);
  const ver = await call('POST', '/api/auth/verify-email', { body: { token: vtoken } });
  check('verificação de e-mail', ver.status === 200 && ver.data?.verified === true, String(ver.status));
  check('token reusado é rejeitado', (await call('POST', '/api/auth/verify-email', { body: { token: vtoken } })).status === 400);
  const ref = await call('POST', '/api/auth/refresh', { token: tok });
  check('refresh devolve token verificado', ref.status === 200 && payload(ref.data.token).email_verified === true);
  check('forgot-password e-mail inexistente = 202', (await call('POST', '/api/auth/forgot-password', { body: { email: `nao-existe-${run}@example.com` } })).status === 202);
  check('forgot-password', (await call('POST', '/api/auth/forgot-password', { body: { email } })).status === 202);
  await sleep(1000);
  const rmail = await mailTo(email, 'senha');
  const rtoken = tokenFrom(rmail);
  check('e-mail de redefinição chega', Boolean(rtoken), rmail?.Subject);
  check('reset-password', (await call('POST', '/api/auth/reset-password', { body: { token: rtoken, password: 'nova-senha1' } })).status === 204);
  check('login com nova senha', Boolean(await login(email, 'nova-senha1')));
  check('senha antiga não funciona', !(await login(email, 'senha123')));
  const prov = await call('GET', '/api/auth/oauth/providers');
  check('OAuth providers', prov.status === 200 && typeof prov.data.google === 'boolean', JSON.stringify(prov.data));
  const start = await call('GET', '/api/auth/oauth/google/start');
  check('OAuth start sem credenciais = 503 (ou 302 se configurado)', prov.data.google ? start.status === 302 : start.status === 503, String(start.status));

  // Alunos: paginação, exportação, documentos, responsáveis
  const page = await call('GET', '/api/students?page=1&page_size=5', { token: admin });
  check('listagem paginada', page.status === 200 && Array.isArray(page.data.items) && page.data.items.length <= 5 && page.data.total >= 1, `total=${page.data?.total} pages=${page.data?.total_pages}`);
  const csv = await call('GET', '/api/students/export?format=csv', { token: admin, raw: true });
  check('exportação CSV', csv.status === 200 && csv.buf.slice(0, 3).toString('hex') === 'efbbbf' && /attachment/.test(csv.headers.get('content-disposition')), `${csv.buf.length} bytes`);
  const pdf = await call('GET', '/api/students/export?format=pdf', { token: admin, raw: true });
  check('exportação PDF', pdf.status === 200 && pdf.buf.slice(0, 4).toString() === '%PDF', `${pdf.buf.length} bytes`);
  const lucas = (await call('GET', '/api/students?q=DS2026001', { token: admin })).data?.items?.[0];
  if (!lucas) { console.error('FAIL  dados de demonstração ausentes: rode antes node scripts/seed-demo.js'); process.exit(1); }
  const fd = new FormData();
  fd.append('kind', 'certidao_nascimento');
  fd.append('file', new Blob([Buffer.from('%PDF-1.4\n%e2e\n')], { type: 'application/pdf' }), 'certidão.pdf');
  const up = await call('POST', `/api/students/${lucas.id}/documents`, { token: admin, body: fd });
  check('upload de documento via gateway', up.status === 201, `${up.status} ${JSON.stringify(up.data).slice(0, 80)}`);
  const bad = new FormData(); bad.append('kind', 'outro'); bad.append('file', new Blob(['MZ executável']), 'x.pdf');
  check('upload com conteúdo inválido é rejeitado', (await call('POST', `/api/students/${lucas.id}/documents`, { token: admin, body: bad })).status === 400);
  if (up.status === 201) {
    const dl = await call('GET', `/api/students/${lucas.id}/documents/${up.data.id}/download`, { token: admin, raw: true });
    check('download de documento', dl.status === 200 && dl.buf.toString().startsWith('%PDF'), dl.headers.get('content-disposition'));
    check('remoção de documento', (await call('DELETE', `/api/students/${lucas.id}/documents/${up.data.id}`, { token: admin })).status === 204);
  }
  const det = await call('GET', `/api/students/${lucas.id}`, { token: admin });
  check('aluno traz responsáveis', det.data?.guardians?.some((g) => g.email === 'responsavel.paula@distrischool.com'));

  // Portal
  const paula = await login('responsavel.paula@distrischool.com', 'Demo@123');
  const me = await call('GET', '/api/students/me', { token: paula });
  check('responsável vê filhos vinculados', me.status === 200 && me.data.length === 2, me.data?.map?.((s) => s.name).join(', '));
  const portal = await call('GET', '/api/academic/portal/students', { token: paula });
  check('portal lista alunos com média/frequência', portal.status === 200 && portal.data.length === 2, JSON.stringify(portal.data?.[0]?.attendance)?.slice(0, 90));
  const pdet = await call('GET', `/api/academic/portal/students/${lucas.id}`, { token: paula });
  check('portal detalhe', pdet.status === 200 && Array.isArray(pdet.data.recent_grades), `notas=${pdet.data?.recent_grades?.length}`);
  const other = (await call('GET', '/api/students?q=DS2026002', { token: admin })).data.items[0];
  check('responsável não vê aluno não vinculado', (await call('GET', `/api/academic/portal/students/${other.id}`, { token: paula })).status === 403);
  check('responsável não acessa histórico de outro aluno', (await call('GET', `/api/academic/students/${other.id}/history`, { token: paula })).status === 403);
  const hpdf = await call('GET', `/api/academic/students/${lucas.id}/history?format=pdf`, { token: paula, raw: true });
  check('histórico em PDF pelo responsável', hpdf.status === 200 && hpdf.buf.slice(0, 4).toString() === '%PDF');
  const unverified = await login(email, 'nova-senha1'); // verificado agora; usar o primeiro token antigo
  check('e-mail não verificado não acessa portal', (await call('GET', '/api/academic/portal/students', { token: tok })).status === 403);

  // Chamada por QR code
  const ana = await login('prof.ana@distrischool.com', 'Demo@123');
  const classes = (await call('GET', '/api/administrative/classes', { token: admin })).data;
  const c6a = classes.find((c) => c.name === '6º Ano A' && c.school_year === 2026);
  // Data mais recente (de hoje para trás) sem frequência da turma: cada execução gera faltas e avisos novos.
  let sessionDate = null;
  for (let back = 0; back < 400 && !sessionDate; back++) {
    const day = new Date(Date.now() - back * 86400000).toISOString().slice(0, 10);
    const existing = await call('GET', `/api/academic/attendance?course_id=${c6a.id}&date=${day}`, { token: admin });
    const rows = Array.isArray(existing.data) ? existing.data : existing.data?.items;
    if (existing.status === 200 && Array.isArray(rows) && rows.length === 0) sessionDate = day;
  }
  check('data livre para a chamada', Boolean(sessionDate), sessionDate);
  const sess = await call('POST', '/api/academic/attendance/sessions', { token: ana, body: { course_id: c6a.id, date: sessionDate, ttl_minutes: 5 } });
  check('professor abre chamada por QR', sess.status === 201 && sess.data.token, String(sess.status));
  const lucasTok = await login('aluno.lucas@distrischool.com', 'Demo@123');
  const ci = await call('POST', '/api/academic/attendance/checkin', { token: lucasTok, body: { token: sess.data.token } });
  check('aluno registra presença pelo QR', ci.status === 200 && ci.data.status === 'present', `${ci.status} ${JSON.stringify(ci.data)}`);
  check('token inválido rejeitado', (await call('POST', '/api/academic/attendance/checkin', { token: lucasTok, body: { token: 'x'.repeat(43) } })).status === 404);
  const sget = await call('GET', `/api/academic/attendance/sessions/${sess.data.id}`, { token: ana });
  check('sessão mostra check-in', sget.data?.checkins?.some((c) => c.student_id === lucas.id), `enrolled=${sget.data?.enrolled} status=${sget.data?.status}`);
  const close = await call('POST', `/api/academic/attendance/sessions/${sess.data.id}/close`, { token: ana, body: { mark_absent: true } });
  check('encerrar chamada marcando ausentes', close.status === 200 && close.data.marked_absent >= 1, `marcados=${close.data?.marked_absent}`);
  check('check-in após encerrar é rejeitado', (await call('POST', '/api/academic/attendance/checkin', { token: lucasTok, body: { token: sess.data.token } })).status === 409);

  // Notificação aos pais: falta da Sofia (DS2026004, vinculada à Paula) marcada pelo fechamento acima
  await sleep(4000);
  const mine = await call('GET', '/api/notifications/mine', { token: paula });
  const brDate = sessionDate.split('-').reverse().join('/');
  const falta = mine.data?.find?.((n) => n.title === 'Falta registrada' && n.message?.includes(brDate));
  check('responsável recebe notificação de falta', Boolean(falta), falta?.message);
  const fmail = await mailTo('responsavel.paula@distrischool.com', 'Falta');
  check('responsável recebe e-mail de falta', Boolean(fmail), fmail?.Subject);
  const unread = await call('GET', '/api/notifications/mine/unread-count', { token: paula });
  check('contador de não lidas', unread.status === 200 && unread.data.count >= 1, String(unread.data?.count));
  check('marcar como lidas', (await call('POST', '/api/notifications/mine/read', { token: paula })).status === 204);

  // Relatórios
  for (const [path, who, tk] of [['/api/academic/reports/overview?academic_year=2026', 'admin', admin], ['/api/academic/reports/attendance?academic_year=2026', 'admin', admin], ['/api/academic/reports/teachers?academic_year=2026', 'admin', admin]]) {
    const r = await call('GET', path, { token: tk });
    check(`relatório ${path.split('/')[4].split('?')[0]} (${who})`, r.status === 200, JSON.stringify(r.data).slice(0, 110));
    for (const f of ['csv', 'pdf']) {
      const x = await call('GET', `${path}&format=${f}`, { token: tk, raw: true });
      check(`  ${f}`, x.status === 200 && x.buf.length > 50, `${x.buf.length} bytes`);
    }
  }
  const anaRep = await call('GET', '/api/academic/reports/teachers?academic_year=2026', { token: ana });
  check('professora vê só o próprio relatório', anaRep.status === 200 && anaRep.data.length === 1 && anaRep.data[0].email === 'prof.ana@distrischool.com', `${anaRep.data?.length} ${anaRep.data?.[0]?.teacher_name} média=${anaRep.data?.[0]?.average}`);
  const att = await call('GET', '/api/academic/attendance/summary?course_id=' + c6a.id + '&academic_year=2026', { token: admin });
  check('filtro de ano letivo na frequência', att.status === 200, JSON.stringify(att.data));
  check('ano letivo inválido = 400', (await call('GET', '/api/academic/attendance?academic_year=abc', { token: admin })).status === 400);

  // Calendário e importação
  const cal = await call('GET', '/api/administrative/calendar?school_year=2026', { token: paula });
  check('calendário visível para família', cal.status === 200 && cal.data.length >= 13, `${cal.data?.length} eventos`);
  const sum = await call('GET', '/api/administrative/calendar/summary?school_year=2026', { token: admin });
  check('resumo de dias letivos', sum.status === 200 && sum.data.school_days > 150, JSON.stringify(sum.data));
  const tpl = await call('GET', '/api/administrative/import/template', { token: admin, raw: true });
  check('modelo de importação .xlsx', tpl.status === 200 && tpl.buf.slice(0, 2).toString() === 'PK', `${tpl.buf.length} bytes`);
  const imp = new FormData(); imp.append('file', new Blob([tpl.buf]), 'modelo.xlsx');
  const dry = await call('POST', '/api/administrative/import?dry_run=true', { token: admin, body: imp });
  check('importação (simulação) do modelo', dry.status === 200 && dry.data.dry_run === true, JSON.stringify(dry.data?.summary));

  const failed = results.filter((r) => r[0] === 'FAIL');
  console.log(`\n${results.length - failed.length}/${results.length} PASS`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error('ERRO', e); process.exit(2); });
