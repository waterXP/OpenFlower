import * as Dotenv from 'dotenv';
Dotenv.config({ path: '.env' });
import { OpenFlowerDataSource } from './modules/database/openflower-data-source';
import config from './config/database';

const ds = new OpenFlowerDataSource(config);
export default ds;
