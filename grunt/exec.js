module.exports = function(grunt) {
	var basedir = grunt.option('basedir') || '';
	var installdir = basedir + '/usr/local/share/templog';

	return {
        build : {
            cmd : 'cd build && jekyll build'
        },
        dev : {
            cmd : 'cd build && jekyll build --watch'
        },
        serve : {
            cmd : 'cd build && jekyll serve --livereload'
		}
	}
}