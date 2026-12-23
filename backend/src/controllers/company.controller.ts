import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import { sendSuccess } from '../utils/apiResponse';
import * as companyService from '../services/company.service';

export const list = asyncHandler(async (req: Request, res: Response) => {
  sendSuccess(res, await companyService.listCompanies(req.query as { search?: string; status?: 'ACTIVE' | 'SUSPENDED' }), 'Companies fetched');
});

export const getOne = asyncHandler(async (req: Request, res: Response) => {
  sendSuccess(res, await companyService.getCompany(req.params.id), 'Company fetched');
});

export const create = asyncHandler(async (req: Request, res: Response) => {
  sendSuccess(res, await companyService.createCompany(req.body, req.user!.sub), 'Company created successfully', 201);
});

export const update = asyncHandler(async (req: Request, res: Response) => {
  sendSuccess(res, await companyService.updateCompany(req.params.id, req.body, req.user!.sub), 'Company updated successfully');
});

export const remove = asyncHandler(async (req: Request, res: Response) => {
  await companyService.deleteCompany(req.params.id, req.body.confirmEmail, req.user!.sub);
  sendSuccess(res, null, 'Company deleted');
});
