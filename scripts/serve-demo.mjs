import { createServer } from 'node:http';
import { serveDemo } from '../server/staticDemo.mjs';

createServer(serveDemo).listen(Number(process.env.PORT ?? 4174), process.env.HOST ?? '127.0.0.1');
