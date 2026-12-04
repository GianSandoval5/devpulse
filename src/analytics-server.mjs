import {createServer} from 'node:http';
import {createAnalyticsService} from './analytics-service.mjs';
const listener=createAnalyticsService({env:process.env});
createServer({requestTimeout:10000,headersTimeout:5000,connectionsCheckingInterval:1000,maxHeaderSize:16384},listener).listen(Number(process.env.PORT||8080),'0.0.0.0');
