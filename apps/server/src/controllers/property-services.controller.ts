import type { NextFunction, Request, Response } from 'express';

import propertyServices from '../services/property-services.service';
import { getUserId } from '../utils';
import { badRequest } from '../utils/http-errors';

/** Route params as strings; a missing one is a client error. */
const param = (req: Request, name: string): string => {
  const value = req.params[name];
  if (typeof value !== 'string' || !value) badRequest(`${name} is required`);
  return value;
};

const actorOf = (req: Request) => ({
  userId: getUserId(req),
  propertyId: param(req, 'id'),
  actorEmail: req.user?.email,
});

/** Wraps a handler: runs it, sends its result as JSON (201 for creation), passes errors on. */
const handle =
  (run: (req: Request) => Promise<unknown>, status = 200) =>
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.status(status).json(await run(req));
    } catch (error) {
      next(error);
    }
  };

export default {
  getServices: handle(req =>
    propertyServices.getPropertyServices(getUserId(req), param(req, 'id')),
  ),
  createMeter: handle(req => propertyServices.createMeter(actorOf(req), req.body), 201),
  updateMeter: handle(req =>
    propertyServices.updateMeter(actorOf(req), param(req, 'meterId'), req.body),
  ),
  archiveMeter: handle(req => propertyServices.archiveMeter(actorOf(req), param(req, 'meterId'))),
  createService: handle(req => propertyServices.createService(actorOf(req), req.body), 201),
  updateService: handle(req =>
    propertyServices.updateService(actorOf(req), param(req, 'serviceId'), req.body),
  ),
  archiveService: handle(req =>
    propertyServices.archiveService(actorOf(req), param(req, 'serviceId')),
  ),
  setPricesFromDate: handle(req => propertyServices.setPricesFromDate(actorOf(req), req.body)),
  updatePrice: handle(req =>
    propertyServices.updatePrice(actorOf(req), param(req, 'priceId'), req.body),
  ),
  deletePrice: handle(req => propertyServices.deletePrice(actorOf(req), param(req, 'priceId'))),
  updateUnits: handle(req => propertyServices.updatePropertyUnits(actorOf(req), req.body)),
};
