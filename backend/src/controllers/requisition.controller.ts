import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import { sendSuccess } from '../utils/apiResponse';
import * as requisitionService from '../services/requisition.service';

export const list = asyncHandler(async (req: Request, res: Response) => {
  const { data, meta } = await requisitionService.listRequisitions(req.query as unknown as Parameters<typeof requisitionService.listRequisitions>[0]);
  sendSuccess(res, data, 'Requisitions fetched', 200, meta);
});

export const getOne = asyncHandler(async (req: Request, res: Response) => {
  sendSuccess(res, await requisitionService.getRequisitionById(req.params.id), 'Requisition fetched');
});

export const create = asyncHandler(async (req: Request, res: Response) => {
  sendSuccess(res, await requisitionService.createRequisition(req.body, req.user!.sub), 'Requisition created successfully', 201);
});

export const update = asyncHandler(async (req: Request, res: Response) => {
  sendSuccess(
    res,
    await requisitionService.updateRequisition(req.params.id, req.body, req.user!.sub, req.user!.permissions),
    'Requisition updated successfully',
  );
});

export const submit = asyncHandler(async (req: Request, res: Response) => {
  sendSuccess(res, await requisitionService.submitRequisition(req.params.id, req.user!.sub), 'Requisition submitted for approval');
});

export const decide = asyncHandler(async (req: Request, res: Response) => {
  const result = await requisitionService.decideRequisition(req.params.id, req.body.approve, req.user!.sub, req.body.rejectedReason);
  sendSuccess(res, result, req.body.approve ? 'Requisition approved' : 'Requisition rejected');
});

export const cancel = asyncHandler(async (req: Request, res: Response) => {
  sendSuccess(res, await requisitionService.cancelRequisition(req.params.id, req.user!.sub), 'Requisition cancelled');
});

export const stockAvailability = asyncHandler(async (req: Request, res: Response) => {
  const { productIds } = req.query as unknown as { productIds: string[] };
  sendSuccess(res, await requisitionService.getStockAvailability(productIds), 'Stock availability fetched');
});

export const issueFromStock = asyncHandler(async (req: Request, res: Response) => {
  sendSuccess(res, await requisitionService.issueRequisitionFromStock(req.body, req.user!.sub), 'Issued from stock');
});
