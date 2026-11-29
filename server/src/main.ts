import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import morgan from "morgan";
import { AppModule } from "./app.module";
import { AllExceptionsFilter } from "./common/all-exceptions.filter";
import { ResponseInterceptor } from "./common/response.interceptor";
import { env, isProduction } from "./config/env";

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  /*
   * In production the edge proxy (deploy/edge.cjs) forwards /api to this
   * server over loopback, so every request arrives from 127.0.0.1. The edge
   * replaces X-Forwarded-For with the real connection address, and trusting
   * only loopback proxies makes that the req.ip — without it the auth rate
   * limit would count all visitors as one. A forwarded header from anywhere
   * else is ignored, so a client cannot spoof its address.
   */
  app.set("trust proxy", "loopback");

  app.use(helmet());
  app.use(morgan(isProduction ? "combined" : "dev"));
  app.use(cookieParser());

  app.enableCors({
    origin: env.CORS_ORIGIN.split(",").map((value) => value.trim()),
    // Sessions are cookies, so the browser needs permission to send them.
    credentials: true,
  });

  // Scenes carry inlined images, so allow generous payloads.
  app.useBodyParser("json", { limit: "10mb" });

  app.setGlobalPrefix("api");
  app.useGlobalInterceptors(new ResponseInterceptor());
  app.useGlobalFilters(new AllExceptionsFilter());
  // Lets Nest close the Mongo connection on SIGINT/SIGTERM before exiting.
  app.enableShutdownHooks();

  if (env.HOST) {
    await app.listen(env.PORT, env.HOST);
  } else {
    await app.listen(env.PORT);
  }
  Logger.log(
    `API listening on http://${env.HOST ?? "localhost"}:${env.PORT}/api`,
    "Bootstrap",
  );
}

void bootstrap();
