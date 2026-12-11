import { Router } from 'express';

import dashboardRouter from './dashboard.routes';
import propertyRouter from './property.routes';
import userRouter from './user.routes';

const routes = Router();

routes.use('/users', userRouter);
routes.use('/properties', propertyRouter);
routes.use('/dashboard', dashboardRouter);

export default routes;
