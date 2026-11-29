// Consultas acadêmicas de média, frequência e histórico escolar por aluno.
const router = require('express').Router();
const gradesController = require('../controllers/grades.controller');
const attendanceController = require('../controllers/attendance.controller');
const historyController = require('../controllers/history.controller');
const { authenticate, requireRole } = require('../middlewares/auth');

router.use(authenticate);
// student/parent passam aqui, mas o serviço só libera alunos do próprio vínculo.
router.get('/:id/history', requireRole('admin', 'teacher', 'staff', 'student', 'parent'), historyController.get);
router.get('/:id/average', requireRole('admin', 'teacher', 'staff'), gradesController.getAverage);
router.get('/:id/attendance', requireRole('admin', 'teacher', 'staff'), attendanceController.summarizeStudent);

module.exports = router;
