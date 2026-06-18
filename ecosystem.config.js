module.exports = {
  apps: [
    {
      name: 'xiaozhi-dialog',
      script: './server.js',
      cwd: __dirname,
      
      instances: 1,
      exec_mode: 'fork',
      
      watch: false,
      ignore_watch: [
        'node_modules',
        'logs',
        'data',
        'session',
        'temp',
        'analysis',
        '*.log',
        '*.db',
        '*.db-shm',
        '*.db-wal'
      ],
      
      max_memory_restart: '1G',
      
      env: {
        NODE_ENV: 'production',
        NODE_OPTIONS: '--max-old-space-size=1024'
      },
      
      env_development: {
        NODE_ENV: 'development'
      },
      
      error_file: './logs/pm2-error.log',
      out_file: './logs/pm2-out.log',
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
      merge_logs: true,
      
      time: true,
      
      autorestart: true,
      max_restarts: 10,
      min_uptime: '10s',
      listen_timeout: 30000,
      kill_timeout: 5000,
      
      wait_ready: false,
      
      cron_restart: '0 4 * * *',
      
      instance_var: 'INSTANCE_ID'
    }
  ]
};
