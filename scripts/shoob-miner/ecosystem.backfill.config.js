/* pm2 app for the polite regular-media backfill worker (2026-12-23).
 * Run: pm2 start ecosystem.backfill.config.js && pm2 save */
module.exports = {
  apps: [{
    name: 'wa-media-backfill',
    script: 'backfill_regular_media.js',
    cwd: __dirname,
    exec_mode: 'fork',
    instances: 1,
    max_memory_restart: '300M',
    env: {
      SHOOB_SOCKS_PROXY: 'socks5h://127.0.0.1:1080',
      MINER_DISK_FLOOR_MB: '5120',
    },
    out_file: '~/.pm2/logs/wa-media-backfill-out.log',
    error_file: '~/.pm2/logs/wa-media-backfill-error.log',
    merge_logs: true,
  }],
};
