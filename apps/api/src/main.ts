import { ValidationPipe, VersioningType } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, NestFastifyApplication } from "@nestjs/platform-fastify";
import cookie from "@fastify/cookie";
import helmet from "@fastify/helmet";
import { Logger } from "nestjs-pino";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { AppModule } from "./app.module";
import { PrismaService } from "./database/prisma.service";

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({ trustProxy: process.env.TRUST_PROXY === "true" }),
    { bufferLogs: true },
  );
  const config = app.get(ConfigService);
  app.useLogger(app.get(Logger));

  await app.register(helmet, {
    contentSecurityPolicy: process.env.NODE_ENV === "production",
  });
  await app.register(cookie, {
    secret: config.getOrThrow<string>("COOKIE_SECRET"),
    hook: "onRequest",
  });
  const allowedOrigins = config
    .getOrThrow<string>("WEB_ORIGIN")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  app.enableCors({
    // Allow configured origins, plus ngrok tunnels used for mobile push testing.
    origin: (origin, callback) => {
      if (!origin) {
        callback(null, true);
        return;
      }
      const isAllowed =
        allowedOrigins.includes(origin) ||
        allowedOrigins.includes("*") ||
        /\.ngrok(-free)?\.(app|dev)$/i.test(origin) ||
        /\.ngrok\.io$/i.test(origin);
      callback(null, isAllowed);
    },
    credentials: true,
    methods: ["GET", "HEAD", "PUT", "PATCH", "POST", "DELETE"],
  });
  app.setGlobalPrefix("api");
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: "1" });
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
      transformOptions: { enableImplicitConversion: false },
    }),
  );

  if (config.getOrThrow<boolean>("ENABLE_SWAGGER")) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle("WiFi Advertisement Platform API")
      .setVersion("1.0")
      .addBearerAuth()
      .build();
    SwaggerModule.setup(
      "api/docs",
      app,
      SwaggerModule.createDocument(app, swaggerConfig),
    );
  }

  await app.get(PrismaService).enableShutdownHooks(app);
  await app.listen({
    port: config.getOrThrow<number>("API_PORT"),
    host: "0.0.0.0",
  });
}

void bootstrap();
