import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import { sendSuccess } from '../utils/apiResponse';
import * as returnService from '../services/return.service';

export const list = asyncHandler(async (req: Request, res: Response) => {
  const { data, meta } = await returnService.listReturns(req.query as unknown as Parameters<typeof returnService.listReturns>[0]);
  sendSuccess(res, data, 'Returns fetched', 200, meta);
});

export const getOne = asyncHandler(async (req: Request, res: Response) => {
  sendSuccess(res, await returnService.getReturnById(req.params.id), 'Return fetched');
});

export const create = asyncHandler(async (req: Request, res: Response) => {
  sendSuccess(res, await returnService.createReturn(req.body, req.user!.sub), 'Return requested successfully', 201);
});

export const decide = asyncHandler(async (req: Request, res: Response) => {
  const result = await returnService.decideReturn(req.params.id, req.body.approve, req.user!.sub);
  sendSuccess(res, result, req.body.approve ? 'Return approved and stock updated' : 'Return rejected');
});
