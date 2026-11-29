const router = require('express').Router();
const controller = require('../controllers/classes.controller');
const { authenticate, requireRole } = require('../middlewares/auth');

router.use(authenticate);
// Nome e horário da turma aparecem também no portal de alunos e responsáveis.
const READERS = ['admin', 'staff', 'teacher', 'student', 'parent'];
router.get('/', requireRole(...READERS), controller.list);
router.get('/:id/schedule', requireRole(...READERS), controller.schedule);
router.get('/:id', requireRole(...READERS), controller.get);
router.post('/', requireRole('admin'), controller.create);
router.put('/:id', requireRole('admin'), controller.update);
router.patch('/:id', requireRole('admin'), controller.update);
router.delete('/:id', requireRole('admin'), controller.remove);

module.exports = router;
