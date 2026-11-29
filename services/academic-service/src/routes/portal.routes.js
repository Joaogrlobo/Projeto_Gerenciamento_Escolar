// Rotas do portal: somente alunos e responsáveis, restritas aos alunos vinculados ao e-mail.
const router = require('express').Router();
const controller = require('../controllers/portal.controller');
const { authenticate, requireRole } = require('../middlewares/auth');

router.use(authenticate, requireRole('student', 'parent'));
router.get('/students', controller.listStudents);
router.get('/students/:id', controller.getStudent);

module.exports = router;
