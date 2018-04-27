/**
 * main.html -> galaxy map
 */
var addStar = function(x,y,type,id,label) {
	/*
     * adds a start to the galaxy map
     * 
     * x,y: number between 0 and 1, normalized coordinates where the star should
     * appear on the galaxy map
     * 
     * type: string, type of the star. One of: red-dwarf, red, orange, yellow,
     * white, blue, neutron, blackhole.
     * 
     * label: array of strings.
     */
	if (x < 0 || x > 1 || y < 0 || y > 1) {
		throw "Coordinates must be given as normalized values between 0 and 1. For example, a star in the center of the map would have the coordinates 0.5 0.5";
	}
	var viewBox = $('#galaxy-map').attr('viewBox').split(' ');
	var width = Number(viewBox[2]), height = Number(viewBox[3]);
	var assembledLabel = "";
	if (Array.isArray(label) && label.length) {
		assembledLabel = '<text class="map-label" y="38" filter="url(#text-bg)"><tspan x="9.6504431">' + label.join('<tspan x="9.6504431" dy="15">') + '</tspan></text>';
	}
	$('#galaxy-map').append('<g id="' + id + '" class="star-container" transform="translate(' + width * x +' ' + height * y +')"><use class="star star-' + type + '" xlink:href="#star" />' + assembledLabel + '</g>');
}
var redrawStars = function(data) {
    $('.star-container').remove();
    data.forEach(function(e) {
        addStar(e.x,e.y,e.type,e.id,[e.name])});
    refresh();
}

var getStars = function() {
    $.get('http://'+ document.domain + '/play.php')
    .done(function(data,textStatus,jqXHR) {
        redrawStars(data);
    });    
}

var newGalaxy = function(numStars) {
    $.get('http://'+ document.domain + '/play.php', 'galaxy=' + numStars)
    .done(function(data,textStatus,jqXHR) {
        redrawStars(data);
    });
}

var getSliderValues = function() {
    /*
     * get the slider values from the form
     */
    var sliderData = {
            planetID: Number($('planetID').value()),
            shipResources: $('shipResources').value(),
            defenseResources: $('defenseResources').value(),
            industryResources: $('industryResources').value(),
            ecoResources: $('ecoResources').value(),
            researchResources: $('researchResources').value()
    };
    return sliderData;
}

var setSliderValues = function(sliderData) {
	/*
     * set the values of the planet control sliders
     * 
     * sliderData: object. Example:
     * 
     * sliderData = { planetID: number, focus: string (one of: shipResources,
     * defenseResources, industryResources, ecoResources, researchResources)
     * shipResources: number (0-100), defenseResources: number (0-100),
     * industryResources: number (0-100), ecoResources: number (0-100),
     * researchResources: number (0-100), };
     */
    
}
var refresh = function() {
    $("#map-container").html($("#map-container").html());
    $('.star').click(function() {
        $('.star.active').removeClass('active');
        $(this).addClass('active');
    });
}

$(function (){
    getStars();
	$('.slider-label').click(function() {
		$('.slider-label.focus').removeClass('focus');
		$(this).addClass('focus');
	});
	$('#zoom-in').click(function(){
		var width = Number($('#galaxy-map').attr('width')) * 1.25;
		$('#galaxy-map').attr('width',"" + width);
		if (width > $("#map-container").width() * 1.4) {
			$('.map-label').show();
			$('.star').attr("transform","scale(1)")
		}
	});
	$('#zoom-out').click(function(){
		var width = Number($('#galaxy-map').attr('width')) * 0.8;
		$('#galaxy-map').attr('width',"" + width);
		if (width <= $("#map-container").width() * 1.4) {
			$('.map-label').hide();
			$('.star').attr("transform","scale(2)")
		}
	});
	$('#mapBG').click(function(e) {
		var mapW = $('#map-container').width(), mapH = $('#map-container').height();
		var posX = e.pageX - $(this).offset().left - mapW / 2, posY = e.pageY - $(this).offset().top - mapH / 2;
		$('#map-container').animate({
			scrollLeft: posX,
			scrollTop: posY
		}, 300);
	});
    $('#newGalaxy').click(function() {newGalaxy(100)});
	$('[data-toggle="tooltip"]').tooltip()
});