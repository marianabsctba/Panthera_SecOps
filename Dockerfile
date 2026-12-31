FROM node:24-alpine AS dependencias
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production ENDERECO=0.0.0.0 PORTA=8150
COPY --from=dependencias /app/node_modules ./node_modules
COPY package.json servidor.js LICENSE ./
COPY motor ./motor
COPY servidor ./servidor
COPY conteudo ./conteudo
COPY publico ./publico
USER node
EXPOSE 8150
HEALTHCHECK --interval=10s --timeout=4s --start-period=20s CMD ["node", "-e", "fetch('http://127.0.0.1:8150/saude/pronto').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "servidor.js"]
