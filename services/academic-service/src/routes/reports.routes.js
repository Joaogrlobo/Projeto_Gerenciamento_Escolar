// Rotas de relatórios gerenciais (JSON, CSV e PDF).
const router = require('express').Router();
const controller = require('../controllers/reports.controller');
const { authenticate, requireRole } = require('../middlewares/auth');

router.use(authenticate);
router.get('/overview', requireRole('admin', 'staff'), controller.overview);
router.get('/attendance', requireRole('admin', 'staff', 'teacher'), controller.attendance);
router.get('/teachers', requireRole('admin', 'staff', 'teacher'), controller.teachers);
router.get('/teachers/:teacherId', requireRole('admin', 'staff', 'teacher'), controller.teacher);

module.exports = router;
