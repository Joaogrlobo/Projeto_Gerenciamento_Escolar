// Rotas de frequência, resumos e chamada por QR Code com controle de acesso escolar.
const router = require('express').Router();
const controller = require('../controllers/attendance.controller');
const sessions = require('../controllers/attendance-sessions.controller');
const { authenticate, requireRole } = require('../middlewares/auth');

router.use(authenticate);
// Rotas específicas antes das genéricas: /checkin e /sessions não podem cair no lançamento em lote.
router.post('/checkin', requireRole('student'), sessions.checkin);
router.post('/sessions', requireRole('admin', 'teacher'), sessions.create);
router.get('/sessions/:id', requireRole('admin', 'teacher'), sessions.get);
router.post('/sessions/:id/close', requireRole('admin', 'teacher'), sessions.close);
router.get('/summary', requireRole('admin', 'teacher', 'staff'), controller.summarize);
router.get('/', requireRole('admin', 'teacher', 'staff'), controller.list);
router.post('/', requireRole('admin', 'teacher'), controller.bulkUpsert);
router.post('/batch', requireRole('admin', 'teacher'), controller.bulkUpsert);
router.put('/bulk', requireRole('admin', 'teacher'), controller.bulkUpsert);

module.exports = router;
