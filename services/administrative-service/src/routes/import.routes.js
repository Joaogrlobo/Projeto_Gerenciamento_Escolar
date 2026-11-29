// Rotas de importação de planilhas (somente admin).
const router = require('express').Router();
const controller = require('../controllers/import.controller');
const { authenticate, requireRole } = require('../middlewares/auth');
const { singleXlsx } = require('../middlewares/upload');

router.use(authenticate);
router.get('/template', requireRole('admin'), controller.template);
router.post('/', requireRole('admin'), singleXlsx('file'), controller.importFile);

module.exports = router;
