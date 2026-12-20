import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import { sendSuccess } from '../utils/apiResponse';
import * as saleService from '../services/sale.service';
import { recordSalePayment } from '../services/payment.service';

export const list = asyncHandler(async (req: Request, res: Response) => {
  const { data, meta } = await saleService.listSales(req.query as unknown as Parameters<typeof saleService.listSales>[0]);
  sendSuccess(res, data, 'Sales fetched', 200, meta);
});

export const getOne = asyncHandler(async (req: Request, res: Response) => {
  sendSuccess(res, await saleService.getSaleById(req.params.id), 'Sale fetched');
});

export const create = asyncHandler(async (req: Request, res: Response) => {
  sendSuccess(res, await saleService.createSale(req.body, req.user!.sub), 'Sale recorded successfully', 201);
});

export const cancel = asyncHandler(async (req: Request, res: Response) => {
  sendSuccess(res, await saleService.cancelSale(req.params.id, req.user!.sub), 'Sale cancelled and stock returned');
});

export const pay = asyncHandler(async (req: Request, res: Response) => {
  sendSuccess(res, await recordSalePayment(req.params.id, req.body, req.user!.sub), 'Payment recorded', 201);
});
