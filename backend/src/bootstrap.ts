import express, { type Express } from "express";
import { NestFactory } from "@nestjs/core";
import { ExpressAdapter, type NestExpressApplication } from "@nestjs/platform-express";
import type { INestApplication } from "@nestjs/common";
import { AppModule } from "./app.module";
import { AllExceptionsFilter } from "./common/filters/all-exceptions.filter";
import { bodyParserErrorMiddleware } from "./common/http/body-parser-error.middleware";
import { jsonContentTypeMiddleware } from "./common/http/json-content-type.middleware";
import { requestIdMiddleware } from "./common/http/request-id.middleware";

/** 1 MB JSON body limit mapped to a clean 413 envelope. */
export const JSON_BODY_LIMIT = "1mb";

/**
 * Builds the Express instance with request-id, JSON-only mutation enforcement,
 * JSON body parser (no urlencoded parser), and body-parser error mapping. Used
 * by both local bootstrap and tests.
 */
export function prepareExpress(): Express {
  const expressApp = express();
  expressApp.disable("x-powered-by");
  expressApp.use(requestIdMiddleware);
  expressApp.use(jsonContentTypeMiddleware);
  expressApp.use(express.json({ limit: JSON_BODY_LIMIT, strict: true }));
  expressApp.use(bodyParserErrorMiddleware);
  return expressApp;
}

/** Applies global Nest configuration shared by local, Vercel, and test apps. */
export function configureNestApp(app: INestApplication): void {
  app.setGlobalPrefix("api");
  app.useGlobalFilters(new AllExceptionsFilter());
}

export interface CreatedApp {
  app: NestExpressApplication;
  expressApp: Express;
}

/**
 * Creates the Nest application with the preconfigured Express adapter, applies
 * global config, and awaits initialization (including the startup migration
 * runner) before it can serve requests. Nest's default logger is disabled so
 * only our structured allowlisted logger writes output.
 */
export async function createApp(): Promise<CreatedApp> {
  const expressApp = prepareExpress();
  const app = await NestFactory.create<NestExpressApplication>(
    AppModule,
    new ExpressAdapter(expressApp),
    { bodyParser: false, logger: false },
  );
  configureNestApp(app);
  await app.init();
  return { app, expressApp };
}
