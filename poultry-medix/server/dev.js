process.env.NODE_ENV = 'development'
// The port Vite forwards /api to (vite.config.js). A preview tool may set PORT for the page; without this
// line the API would listen on the page's own port and /api would answer 502.
process.env.PORT = process.env.API_PORT || '8787'
await import('./index.js')
