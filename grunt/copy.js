module.exports = {
  src: {
    files: [
      {
        expand: true,
        dot: true,
        cwd: '_src/',
        src: ['**/*'],
        dest: 'build/'}
    ]
  },
  assets: {
    files: [
      {
        expand: true,
        cwd: 'assets/',
        src: ['**/*.*'],
        dest: 'build/assets/'}
    ]
  },
  img: {
    files: [
      {
        expand: true,
        cwd: 'assets/img/',
        src: ['*.*'],
        dest: 'build/assets/img/'}
    ]
  },
  bootstrapfonts: {
    files: [
      {
        expand: true,
        cwd: 'node_modules/bootstrap/fonts/',
        src: ['*.*'],
        dest: 'build/assets/fonts/'}
    ]
  },
  bootstrapdist: {
    files: [
      {
        expand: true,
        cwd: 'node_modules/bootstrap/dist/',
        src: ['**/*.*'],
        dest: 'build/assets/'}
    ]
  },
  jquerydist: {
    files: [
      {
        expand: true,
        cwd: 'node_modules/jquery/dist/',
        src: ['*.{js,map}'],
        dest: 'build/assets/js'}
    ]
  }
}