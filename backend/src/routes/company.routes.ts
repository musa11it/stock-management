import { NextFunction, Request, Response, Router } from 'express';
import * as companyController from '../controllers/company.controller';
import { authenticate } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { assertFullAccess } from '../services/authorization.service';
import { createCompanySchema, deleteCompanySchema, listCompaniesSchema, updateCompanySchema } from '../validators/company.validator';
import { idParam } from '../validators/common';

/** Managing companies is reserved for full-access accounts (SUPER_ADMIN). */
async function requireFullAccess(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    await assertFullAccess(req.user!.sub);
    next();
  } catch (err) {
    next(err);
  }
}

const router = Router();
router.use(authenticate, requireFullAccess);

router.get('/', validate(listCompaniesSchema), companyController.list);
router.get('/:id', validate(idParam), companyController.getOne);
router.post('/', validate(createCompanySchema), companyController.create);
router.patch('/:id', validate(updateCompanySchema), companyController.update);
router.delete('/:id', validate(deleteCompanySchema), companyController.remove);

export default router;
