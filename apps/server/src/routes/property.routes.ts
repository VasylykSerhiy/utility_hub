import { monthSchema, updateMonthSchema } from '@workspace/utils/schemas/month';
import {
  addMemberSchema,
  createPropertySchema,
  updateMemberRoleSchema,
  updatePropertySchema,
} from '@workspace/utils/schemas/property';
import {
  meterCreateSchema,
  meterUpdateSchema,
  pricesFromDateSchema,
  priceUpdateSchema,
  propertyUnitsSchema,
  serviceCreateSchema,
  serviceUpdateSchema,
} from '@workspace/utils/schemas/services';
import { Router } from 'express';

import { propertyController } from '../controllers';
import propertyServicesController from '../controllers/property-services.controller';
import { authMiddleware } from '../middlewares';
import { validateRequest } from '../utils/validation.util';

const propertyRouter = Router();

propertyRouter.get('/', authMiddleware.requireAuth, propertyController.getProperties);

propertyRouter.get('/:id', authMiddleware.requireAuth, propertyController.getProperty);

propertyRouter.post(
  '/',
  authMiddleware.requireAuth,
  validateRequest(createPropertySchema),
  propertyController.createProperty,
);

propertyRouter.put(
  '/:id',
  authMiddleware.requireAuth,
  validateRequest(updatePropertySchema),
  propertyController.updateProperty,
);

propertyRouter.delete('/:id', authMiddleware.requireAuth, propertyController.deleteProperty);

propertyRouter.get('/:id/months', authMiddleware.requireAuth, propertyController.getMonths);

propertyRouter.get('/:id/months/:monthId', authMiddleware.requireAuth, propertyController.getMonth);

propertyRouter.post(
  '/:id/months',
  authMiddleware.requireAuth,
  validateRequest(monthSchema),
  propertyController.createMonth,
);

propertyRouter.put(
  '/:id/months/:monthId',
  authMiddleware.requireAuth,
  validateRequest(updateMonthSchema),
  propertyController.editMonth,
);
propertyRouter.delete(
  '/:id/months/:monthId',
  authMiddleware.requireAuth,
  propertyController.deleteMonth,
);

propertyRouter.get(
  '/:id/last-tariff',
  authMiddleware.requireAuth,
  propertyController.getLastTariff,
);

propertyRouter.get('/:id/tariffs', authMiddleware.requireAuth, propertyController.getTariffs);

propertyRouter.get('/:id/metrics', authMiddleware.requireAuth, propertyController.getMetrics);

propertyRouter.get(
  '/:id/members',
  authMiddleware.requireAuth,
  propertyController.getPropertyMembers,
);
propertyRouter.get(
  '/:id/audit-log',
  authMiddleware.requireAuth,
  propertyController.getPropertyAuditLog,
);
propertyRouter.post(
  '/:id/members',
  authMiddleware.requireAuth,
  validateRequest(addMemberSchema),
  propertyController.addPropertyMember,
);
propertyRouter.patch(
  '/:id/members/:memberId',
  authMiddleware.requireAuth,
  validateRequest(updateMemberRoleSchema),
  propertyController.updatePropertyMemberRole,
);
propertyRouter.delete(
  '/:id/members/:memberId',
  authMiddleware.requireAuth,
  propertyController.removePropertyMember,
);

// --- Meters, services, prices (own services, stage 2) ---
const auth = authMiddleware.requireAuth;
const ps = propertyServicesController;

propertyRouter.get('/:id/services', auth, ps.getServices);
propertyRouter.patch('/:id/units', auth, validateRequest(propertyUnitsSchema), ps.updateUnits);

propertyRouter.post('/:id/meters', auth, validateRequest(meterCreateSchema), ps.createMeter);
propertyRouter.patch(
  '/:id/meters/:meterId',
  auth,
  validateRequest(meterUpdateSchema),
  ps.updateMeter,
);
propertyRouter.delete('/:id/meters/:meterId', auth, ps.archiveMeter);

propertyRouter.post('/:id/services', auth, validateRequest(serviceCreateSchema), ps.createService);
propertyRouter.patch(
  '/:id/services/:serviceId',
  auth,
  validateRequest(serviceUpdateSchema),
  ps.updateService,
);
propertyRouter.delete('/:id/services/:serviceId', auth, ps.archiveService);

propertyRouter.post(
  '/:id/prices',
  auth,
  validateRequest(pricesFromDateSchema),
  ps.setPricesFromDate,
);
propertyRouter.patch(
  '/:id/prices/:priceId',
  auth,
  validateRequest(priceUpdateSchema),
  ps.updatePrice,
);
propertyRouter.delete('/:id/prices/:priceId', auth, ps.deletePrice);

export default propertyRouter;
