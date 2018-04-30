module.exports = function (grunt) {
    require('load-grunt-config')(grunt);
    grunt.registerTask('assembledev', [ 'copy:src', 'copy:assets' ]);
    grunt.registerTask('dev', [ 'clean', 'assembledev', 'replace:mac', 'exec:dev' ]);
    grunt.registerTask('default', [ 'clean', 'copy:src', 'copy:assets',
            'concat', 'uglify', 'cssmin', 'processhtml' ]);
    grunt.registerTask('build', [ 'default', 'replace:mac', 'exec:build' ]);
};
