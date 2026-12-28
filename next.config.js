/** @type {import('next').NextConfig} */
const { createContentSecurityPolicy } = require('./config/content-security-policy.cjs');
const { excludeUnusedRouteJavaScript, addOfflinePageToPrecache } = require('./config/pwa-precache.cjs');

// 通信できない画面遷移にだけ、事前保存した公開の /offline を返す（SW内に文字列として埋め込まれる）。
// 個人用の画面はどこにも保存しないため、オフライン時に表示できるのはホームとこの画面だけ。
const offlineDocumentFallback = async () => (await caches.match('/offline', {
  cacheName: `workbox-precache-v2-${self.registration.scope}`,
  ignoreSearch: true,
})) || undefined;

const withPWA = require('next-pwa')({
  dest: 'public',
  // next-pwa 5.6 の自動登録は Pages Router の main.js にしか入らず、App Router では動かない。
  // 登録は app/_components/ServiceWorkerRegistration.tsx から本番だけ明示的に行う。
  register: false,
  reloadOnOnline: false,
  skipWaiting: true,
  // next-pwa標準のstart-urlは '/' の応答を状態コードや保存可否に関係なく保存するため使わず、
  // 下の start-url-v2 ルールで公開HTMLだけを保存する。'/' を事前保存（古いHTMLの固定）もしない。
  dynamicStartUrl: false,
  cacheStartUrl: false,
  // SWの起動を待たずに画面のHTML取得を始め、SW導入による表示の遅れを抑える。
  navigationPreload: true,
  // App Router's build manifest is internal and returns 404 on Vercel.
  // Precaching it would abort installation of the entire service worker.
  buildExcludes: [/app-build-manifest\.json$/, excludeUnusedRouteJavaScript],
  // オフライン時の代替画面。静的に生成される公開ページで、ビルドごとに更新する。
  manifestTransforms: [addOfflinePageToPrecache],
  // 直下の画像でオフライン時に必要なのは、/offline に出すアイコンだけ。ほかは初回の通信量が増えるだけなので保存しない。
  publicExcludes: ['!noprecache/**/*', '!*.{png,svg}', 'icon-192x192.png'],
  disable: process.env.NODE_ENV === 'development',
  // 既に配布済みの古いSWが作成したキャッシュ（api-cache/pages等）を削除する
  importScripts: ['/sw-cache-cleanup.js'],
  runtimeCaching: [
    {
      // URL全体に対する拡張子ルールより先に、クエリ付きAPIも除外する。
      urlPattern: ({ url }) => url.pathname.startsWith('/api/'),
      handler: 'NetworkOnly',
    },
    {
      // アフィリエイト広告(A8.net)はキャッシュしない。
      // 特に1x1の計測ピクセルがキャッシュされると成果計測が壊れるため、画像ルールより先に置く。
      urlPattern: ({ url }) => url.hostname === 'a8.net' || url.hostname.endsWith('.a8.net'),
      handler: 'NetworkOnly',
    },
    {
      // ホーム('/')への画面遷移だけは、前回表示した公開HTMLをオフライン時に再表示する。
      // クエリ付き（'/?' を含む）・リダイレクト・エラー・private/no-store の応答は保存しない。
      // 古いビルドのHTMLが新しい事前保存と食い違わないよう、新しいSWの有効化時に削除する（sw-cache-cleanup.js）。
      urlPattern: ({ url, request }) => request.mode === 'navigate' && url.href === `${self.location.origin}/`,
      handler: 'NetworkFirst',
      options: {
        cacheName: 'start-url-v2',
        plugins: [{
          cacheWillUpdate: async ({ response }) => {
            if (!response || response.status !== 200 || response.type !== 'basic' || response.redirected) return null;
            if (!/^text\/html(;|$)/i.test(response.headers.get('Content-Type') || '')) return null;
            if (/private|no-store/i.test(response.headers.get('Cache-Control') || '')) return null;
            return response;
          },
          handlerDidError: offlineDocumentFallback,
        }],
        expiration: {
          maxEntries: 1,
        },
      },
    },
    {
      // その他の画面遷移（授業・マイページ・認証画面など）は保存も再利用もしない。
      // 通信できないときだけ /offline を返す。
      urlPattern: ({ url, request }) => request.mode === 'navigate' && url.origin === self.location.origin,
      handler: 'NetworkOnly',
      options: {
        plugins: [{ handlerDidError: offlineDocumentFallback }],
      },
    },
    {
      urlPattern: ({ url, request }) => url.protocol === 'https:' && url.hostname === 'fonts.googleapis.com' && request.destination === 'style',
      handler: 'CacheFirst',
      options: {
        cacheName: 'google-fonts',
        expiration: {
          maxEntries: 10,
          maxAgeSeconds: 60 * 60 * 24 * 365, // 1年
        },
      },
    },
    {
      urlPattern: ({ url, request }) => url.protocol === 'https:' && url.hostname === 'fonts.gstatic.com' && request.destination === 'font',
      handler: 'CacheFirst',
      options: {
        cacheName: 'google-fonts-static',
        expiration: {
          maxEntries: 10,
          maxAgeSeconds: 60 * 60 * 24 * 365, // 1年
        },
      },
    },
    {
      // public直下で管理する公開画像だけを保存する。動的ページは拡張子でも除外する。
      // next/image の最適化URLも、元画像が同じ許可リストに完全一致するときだけ保存する。
      // SWの制御下で一度表示したロゴ（ヘッダー・フッター）を、以後のオフライン画面でも表示するため。
      // 初回訪問の直後（制御前に読み込んだ画像）は保存されない。Googleのアイコン等の外部画像は対象外。
      urlPattern: ({ url, request }) => request.destination === 'image' && url.origin === self.location.origin && [
        '/apple-touch-icon.png', '/gatareview_ogp.png', '/green-footer-title.png', '/green-title.svg',
        '/icon-120x120.png', '/icon-128x128.png', '/icon-144x144.png', '/icon-152x152.png',
        '/icon-16x16.png', '/icon-192x192.png', '/icon-32x32.png', '/icon-384x384.png',
        '/icon-512x512.png', '/icon-72x72.png', '/icon-96x96.png', '/icon.png', '/ogp.png',
        '/white-header-title.png', '/white-title.svg',
      ].includes(url.pathname === '/_next/image' && url.searchParams.getAll('url').length === 1
        ? url.searchParams.get('url')
        : url.pathname),
      handler: 'CacheFirst',
      options: {
        cacheName: 'images-v2',
        plugins: [{
          cacheWillUpdate: async ({ response }) => {
            if (!response || response.status !== 200 || !response.headers.get('Content-Type')?.startsWith('image/')) return null;
            if (/private|no-store/i.test(response.headers.get('Cache-Control') || '')) return null;
            return response;
          },
        }],
        expiration: {
          maxEntries: 100,
          maxAgeSeconds: 60 * 60 * 24 * 30, // 30日
        },
      },
    },
    {
      urlPattern: ({ url, request }) => url.origin === self.location.origin && url.pathname.startsWith('/_next/static/') && (
        (request.destination === 'script' && url.pathname.endsWith('.js')) ||
        (request.destination === 'style' && url.pathname.endsWith('.css'))
      ),
      handler: 'StaleWhileRevalidate',
      options: {
        cacheName: 'static-resources-v2',
        plugins: [{
          cacheWillUpdate: async ({ response }) => {
            if (!response || response.status !== 200 || !/^(application\/javascript|text\/javascript|text\/css)(;|$)/i.test(response.headers.get('Content-Type') || '')) return null;
            if (/private|no-store/i.test(response.headers.get('Cache-Control') || '')) return null;
            return response;
          },
        }],
        expiration: {
          maxEntries: 100,
          maxAgeSeconds: 60 * 60 * 24 * 7, // 7日
        },
      },
    },
  ],
});

const nextConfig = {
  // React strictMode
  reactStrictMode: true,

  // X-Powered-By: Next.js を返さない（使用フレームワークを外部に知らせる必要がないため）
  poweredByHeader: false,

  // next dev が AGENTS.md に指示文を自動で書き足すのを止める（内容はこのリポジトリで管理する）。
  agentRules: false,
  experimental: { agentUpgrade: false },

  // Next.js 16 の開発サーバーは localhost 以外からの開発用リソースの取得を拒否し、画面が操作できなくなる。
  // スマホの実機で確認するときは、開発機の LAN の IP も一時的に加える。本番には影響しない。
  allowedDevOrigins: ['127.0.0.1'],

  // E2E では、テスト前にコンパイルしたページを最後まで残す。既定では60秒使われないページが破棄され、
  // 次に開いたときの再コンパイルでテストが時間切れになる。next dev だけの設定で、本番には影響しない。
  ...(process.env.E2E_KEEP_COMPILED_PAGES === 'true'
    ? { onDemandEntries: { maxInactiveAge: 60 * 60 * 1000, pagesBufferLength: 100 } }
    : {}),

  // Next.js は metadata（title・canonical・robots）を後から送るため、Googlebot には
  // <body> 側に出ることがある。Google は <head> 以外の canonical を使わないので、
  // Googlebot にも <head> に出す（ブロッキング描画）。残りは Next.js の既定の一覧
  // （next/dist/shared/lib/router/utils/html-bots.js の HTML_LIMITED_BOT_UA_RE）と同じ。
  htmlLimitedBots: /Googlebot|[\w-]+-Google|Google-[\w-]+|Chrome-Lighthouse|Slurp|DuckDuckBot|baiduspider|yandex|sogou|bitlybot|tumblr|vkShare|quora link preview|redditbot|ia_archiver|Bingbot|BingPreview|applebot|facebookexternalhit|facebookcatalog|Twitterbot|LinkedInBot|Slackbot|Discordbot|WhatsApp|SkypeUriPreview|Yeti|googleweblight/i,

  // OGP生成はNode.js実行環境からロゴを読むため、公開配信とは別に同梱する。
  outputFileTracingIncludes: {
    '/lectures/*/opengraph-image': ['./public/green-footer-title.png'],
  },

  // Webpack設定を最小限に抑制
  webpack: (config, { isServer }) => {
    // Canvas依存関係の問題を解決
    config.resolve.alias.canvas = false;
    config.resolve.alias.encoding = false;

    return config;
  },

  // ホーム画面のアイコンの「レビュー投稿」は、以前この画面のないURLを指していた。
  // manifest.json は端末に長く保存されるため、古いURLを開く端末を投稿先の検索へ案内する。
  async redirects() {
    return [{ source: '/lectures/new', destination: '/reviews/new', permanent: false }];
  },

  // PWA関連ヘッダー設定
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [{
          key: 'Content-Security-Policy',
          value: createContentSecurityPolicy({
            production: process.env.NODE_ENV === 'production',
            apiBaseUrl: process.env.NEXT_PUBLIC_ENV,
            sentryDsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
          }),
        }],
      },
      {
        source: '/sw.js',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=0, must-revalidate',
          },
          {
            key: 'Service-Worker-Allowed',
            value: '/',
          },
        ],
      },
      {
        // 名前・アイコン・ショートカットの変更が利用中の端末にも届くよう、開くたびに更新を確認させる
        source: '/manifest.json',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=0, must-revalidate',
          },
        ],
      },
    ];
  },

  // 画像最適化設定
  images: {
    // サイト内の画像で変換するのは、next/image で表示しているロゴとアイコンだけにする。
    // 画像を next/image で新しく使うときは、ここにも追加する（ないと開発中にエラーになる）。
    localPatterns: ['/white-header-title.png', '/green-footer-title.png', '/icon-96x96.png']
      .map(pathname => ({ pathname, search: '' })),
    remotePatterns: [
      // Googleのプロフィール画像（/a/<id>=s96-c、旧形式は/a-/）だけを最適化する。
      // ホスト全体を許可すると、同じホストのアバター以外の画像（フォト・ドライブ等）も取得・変換できてしまう。
      // サイズ指定（=sN）や品質の違いによる変換回数の増加までは防げない。
      { protocol: 'https', hostname: 'lh3.googleusercontent.com', port: '', pathname: '/a/*', search: '' },
      { protocol: 'https', hostname: 'lh3.googleusercontent.com', port: '', pathname: '/a-/*', search: '' },
      ...(process.env.NODE_ENV !== 'production'
        ? [{ protocol: 'http', hostname: 'localhost' }, { protocol: 'http', hostname: '127.0.0.1' }]
        : []),
    ],
    formats: ['image/webp', 'image/avif'],
    // Next.js 16 はローカルIPからの画像取得を既定で拒否する。開発環境の localhost の画像だけ従来どおり許可する。
    dangerouslyAllowLocalIP: process.env.NODE_ENV !== 'production',
  },
};

module.exports = require('@sentry/nextjs/config').withSentryConfig(withPWA(nextConfig), {
  silent: true,
  telemetry: false,
  sourcemaps: { disable: true },
  // 性能計測とSDK自身のデバッグ出力は使っていないので、ブラウザに配るコードから外す
  webpack: { treeshake: { removeTracing: true, removeDebugLogging: true } },
});
