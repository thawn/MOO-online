/**
 * main.html -> galaxy map
 */
var addStar = function(x,y,type,id,name,label) {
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
	$('#galaxy-map').append('<g id="star' + id + '" class="star-container" data-star-name="'+name+'" transform="translate(' + width * x +' ' + height * y +')"><use class="star star-' + type + '" xlink:href="#star" />' + assembledLabel + '</g>');
}
var redrawStars = function(data) {
    if (data instanceof Array) {
        $('.star-container').remove();
        data.forEach(function(e) {
            addStar(e.x,e.y,e.type,e.id,e.name,[e.name])});
        refresh();
    }
}

var getStars = function(uids) {
    $.get('http://'+ document.domain + '/play.php?action=get_stars', { 'data': {'uids': uids}})
    .done(function(data,textStatus,jqXHR) {
        redrawStars(data);
        getPlanets(uids);
    });    
}

var getPlanets = function(uids) {
    $.get('http://'+ document.domain + '/play.php?action=get_planets', { 'data': {'uids': uids}})
    .done(function(data,textStatus,jqXHR) {
        if (data instanceof Array) {
            data.forEach(function(planet) {
                var planets = new Object;
                if ($('#star'+planet.star_id).data('planets')) {
                    planets = $('#star'+planet.star_id).data('planets');
                }
                planets[planet.id] = planet;
                $('#star'+planet.star_id).data('planets', planets);
            });
        }
    });    
}

var newGalaxy = function(numStars) {
    $.post('http://'+ document.domain + '/play.php?action=new_galaxy', { 'data': { 'num_stars': numStars}})
    .done(function(data,textStatus,jqXHR) {
        redrawStars(data);
        getPlanets();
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

var setSliderValues = function(planet) {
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
    var sliders = ['shipResources', 'defenseResources', 'industryResources', 'ecoResources', 'researchResources'];
    $('#planetId').val(planet.id);
    $('#currentPopulation').html(planet.population + '/' + planet.max_pop);
    $('#currentIndustry').html('' + planet.industry);
    $('#currentDefense').html('' + planet.defense);
    sliders.forEach(function(slider) {
        $('#'+slider).val(planet[slider]);
    });
    $('.slider-label.focus').removeClass('focus');
    $('#'+planet.focus+'-label').addClass('focus');
}

var adjustSliderValues = function(active) {
    var values = 0;
    $('#planetInfo').find('input[type="range"]').each(function(ind,el){
        values += Number(el.value);
    });
    var focusSlider = $('.focus').siblings('input[type=range]');
    var focusVal = Number(focusSlider.val());
    var newVal = focusVal + 100 - values;
    var activeVal = Number(active.val());
    if (newVal < 0) {
        activeVal += newVal
        focusSlider.val(0);
        active.val(activeVal)
    } else {
        focusSlider.val(newVal);
    }
}

var refresh = function() {
    $("#map-container").html($("#map-container").html());
    $('.star').click(function() {
        $('.star.active').removeClass('active');
        $(this).addClass('active');
        $('#starName').html($(this).parent().attr('data-star-name'));
        showStarControls();
        var planets = $(this).parent().data('planets');
        if (planets) {
            $('#planetInfo').show();
            var html = '';
            for (var id in planets) {
                html += '<li class="nav-item"><a id="planetTab' + id + '" class="nav-link p-1 planet-tab" role="tab">'+planets[id].name+'</a></li>';
            };
            $('#selectPlanet').html(html);
            for (var id in planets) {
                $('#planetTab' + id).data('planet', planets[id]);
            }
            $('#selectPlanet>li>a').click(function(){
                $('.planet-tab').removeClass('active');
                $(this).addClass('active');
                var planet = $(this).data('planet');
                setSliderValues(planet);
            });
            $('#selectPlanet').children(":first").children(":first").click();
        } else {
            $('#planetInfo').hide();
        }
    });
    $('#mapBG').click(function(e) {
        hideStarControls();
        var mapW = $('#map-container').width(), mapH = $('#map-container').height();
        var posX = e.pageX - $(this).offset().left - mapW / 2, posY = e.pageY - $(this).offset().top - mapH / 2;
        $('#map-container').animate({
            scrollLeft: posX,
            scrollTop: posY
        }, 300);
    });
}
var hideStarControls = function(){
    $('#starControls').hide();
    $('#controlColumn').removeClass('d-md-block');
    $('#mapColumn').removeClass('col-md-9');
}
var showStarControls = function(){
    $('#starControls').show();
    $('#controlColumn').addClass('d-md-block');
    $('#mapColumn').addClass('col-md-9');
}

var zoomLevel=1;
var submitTimeout = 5;

$(function (){
    hideStarControls();
    getStars();
	$('.slider-label').click(function() {
		$('.slider-label.focus').removeClass('focus');
		$(this).addClass('focus');
	});
	$('#planetInfo').find('input[type="range"]').change(function(){
	    adjustSliderValues($(this));
	});
	$('#zoom-in').click(function(){
		var width = Number($('#galaxy-map').attr('width')) * 1.25;
		$('#galaxy-map').attr('width',"" + width);
		zoomLevel *= 1.25;
		if (zoomLevel > 0.7) {
			$('.map-label').show();
			$('.star').attr("transform","scale(1)")
		}
	});
	$('#zoom-out').click(function(){
		var width = Number($('#galaxy-map').attr('width')) * 0.8;
		$('#galaxy-map').attr('width',"" + width);
		zoomLevel *= 0.8;
		if (zoomLevel < 0.8) {
			$('.map-label').hide();
			$('.star').attr("transform","scale(2)")
		}
	});
    $('#newGalaxy').click(function() {newGalaxy($('#numStars').val())});
	$('[data-toggle="tooltip"]').tooltip();
});