module.exports = {
	mac : {
		options : {
			patterns : [ {
				match : /_site/g,
				replacement : '/Library/Webserver/Documents'
			} ]
		},
		files : [ {
			expand : true,
			flatten : true,
			src : [ '_src/_config.yml' ],
			dest : 'build/'
		} ]
	}
};