# build stage
FROM node:20-slim AS build
WORKDIR /app
COPY package.json ./
RUN npm install
COPY . .
RUN npm run build

# runtime stage, non-root
FROM node:20-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
RUN useradd --uid 10002 --create-home nextjs
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
USER nextjs
EXPOSE 3000
CMD ["node", "server.js"]
