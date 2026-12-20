import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import { sendSuccess } from '../utils/apiResponse';
import * as goodsReceiptService from '../services/goodsReceipt.service';

export const list = asyncHandler(async (req: Request, res: Response) => {
  const { data, meta } = await goodsReceiptService.listGoodsReceipts(req.query as unknown as Parameters<typeof goodsReceiptService.listGoodsReceipts>[0]);
  sendSuccess(res, data, 'Goods receipts fetched', 200, meta);
});

export const getOne = asyncHandler(async (req: Request, res: Response) => {
  sendSuccess(res, await goodsReceiptService.getGoodsReceiptById(req.params.id), 'Goods receipt fetched');
});

export const reverse = asyncHandler(async (req: Request, res: Response) => {
  const result = await goodsReceiptService.reverseGoodsReceipt(req.params.id, req.body, req.user!.sub);
  sendSuccess(res, result, result.status === 'CANCELLED' ? 'Goods receipt deleted' : 'Goods receipt items deleted');
});

export const deletable = asyncHandler(async (req: Request, res: Response) => {
  sendSuccess(res, await goodsReceiptService.getGoodsReceiptDeletable(req.params.id), 'Deletable quantities fetched');
});
