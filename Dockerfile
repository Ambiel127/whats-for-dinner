# 使用 Docker 内置 frontend；不额外从 Docker Hub 拉取 syntax 镜像。

# ---- build ----------------------------------------------------------------
# 两阶段构建：第一阶段带 devDependencies 与编译工具，产出 dist 与裁剪后的
# node_modules；第二阶段只带运行时必需的文件。
FROM node:22-bookworm-slim AS build

WORKDIR /app

# 默认官方源；受限网络可指定可信镜像，APT 仍验证 Debian archive 签名与包 hash。
ARG DEBIAN_MIRROR=deb.debian.org

# better-sqlite3 是原生模块，没有预编译产物时需要从源码构建。
RUN sed -i "s|deb.debian.org|${DEBIAN_MIRROR}|g" /etc/apt/sources.list.d/debian.sources \
 && apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ ca-certificates \
 && rm -rf /var/lib/apt/lists/*

# 先只拷贝清单，让依赖层在源码变化时仍可复用。
COPY package.json package-lock.json ./
RUN npm ci

# 前端必须构建为 live 数据层。默认 mock 会把原型数据带上线。
ARG VITE_API_MODE=live
ENV VITE_API_MODE=${VITE_API_MODE}

COPY . .
RUN npm run build \
 && npm prune --omit=dev

# ---- runtime --------------------------------------------------------------
FROM node:22-bookworm-slim AS runtime

ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0 \
    DATA_DIR=/data \
    BACKUP_DIR=/backups \
    LOG_LEVEL=info

WORKDIR /app

ARG DEBIAN_MIRROR=deb.debian.org

# tini 负责转发信号，否则 SIGTERM 不会到达 node，容器要等超时才停。
RUN sed -i "s|deb.debian.org|${DEBIAN_MIRROR}|g" /etc/apt/sources.list.d/debian.sources \
 && apt-get update \
 && apt-get install -y --no-install-recommends tini \
 && rm -rf /var/lib/apt/lists/*

COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/scripts/restore.mjs ./scripts/restore.mjs

# 数据与备份目录在同一次构建里创建并归属 node 用户。
# 具名卷首次挂载时会用镜像里该路径的内容与所有者初始化，因此 node 用户可写。
# 若改用宿主机 bind mount，需要在宿主机上执行 chown 1000:1000。
RUN mkdir -p /data /backups && chown -R node:node /data /backups

USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "dist/server/index.js"]
