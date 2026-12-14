import { defineMiddleware } from 'astro:middleware';
import { env } from 'cloudflare:workers';
import { guardRequest } from './lib/http/guard';

export const onRequest = defineMiddleware((context, next) =>
  guardRequest(
    context.request,
    env,
    async (user) => {
      if (user) context.locals.user = user;
      return next();
    },
    undefined,
    context.routePattern,
  ),
);
