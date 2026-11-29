// Rotas de alunos com autenticação e perfis autorizados (/export, /me e /access-log antes de /:id).
const router = require('express').Router();
const studentsController = require('../controllers/students.controller');
const guardiansController = require('../controllers/guardians.controller');
const documentsController = require('../controllers/documents.controller');
const privacyController = require('../controllers/privacy.controller');
const { authenticate, requireRole } = require('../middlewares/auth');
const { uploadDocumentFile } = require('../middlewares/upload');

const staff = requireRole('admin', 'teacher', 'staff');
const office = requireRole('admin', 'staff');

router.use(authenticate);
router.get('/', staff, studentsController.list);
router.get('/export', office, studentsController.exportFile);
router.get('/me', requireRole('student', 'parent'), studentsController.mine);
router.get('/access-log', requireRole('admin'), privacyController.accessLog);
router.get('/:id', staff, studentsController.get);
router.post('/', office, studentsController.create);
router.put('/:id', office, studentsController.update);
router.delete('/:id', requireRole('admin'), studentsController.remove);
router.post('/:id/anonymize', requireRole('admin'), privacyController.anonymize);

router.get('/:id/guardians', staff, guardiansController.list);
router.post('/:id/guardians', office, guardiansController.create);
router.delete('/:id/guardians/:guardianId', office, guardiansController.remove);

router.get('/:id/documents', office, documentsController.list);
router.post('/:id/documents', office, uploadDocumentFile, documentsController.upload);
router.get('/:id/documents/:docId/download', office, documentsController.download);
router.delete('/:id/documents/:docId', office, documentsController.remove);

module.exports = router;
