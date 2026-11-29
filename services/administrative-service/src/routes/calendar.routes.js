// Rotas do calendário escolar; leitura liberada para todos os perfis autenticados.
const router = require('express').Router();
const controller = require('../controllers/calendar.controller');
const { authenticate, requireRole } = require('../middlewares/auth');

const readers = requireRole('admin', 'staff', 'teacher', 'student', 'parent');
const writers = requireRole('admin', 'staff');

router.use(authenticate);
router.get('/', readers, controller.list);
router.get('/summary', readers, controller.summary);
router.post('/holidays/national', writers, controller.nationalHolidays);
router.get('/:id', readers, controller.get);
router.post('/', writers, controller.create);
router.put('/:id', writers, controller.update);
router.patch('/:id', writers, controller.update);
router.delete('/:id', writers, controller.remove);

module.exports = router;
