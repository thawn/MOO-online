module.exports = {
  dist: {
    src: [
      'node_modules/jquery/dist/jquery.js',
      'node_modules/bootstrap/dist/js/bootstrap.js',
      'node_modules/bootstrap-datepicker/dist/js/bootstrap-datepicker.js',
      'assets/js/custom.js'
    ],
    dest: 'build/assets/js/jquery_bootstrap_custom.js'
  },
  css: {
    src: [
      'node_modules/bootstrap/dist/css/bootstrap.css',
      'assets/css/custom.css'
    ],
    dest: 'build/assets/css/bootstrap_custom.css'
  }
};