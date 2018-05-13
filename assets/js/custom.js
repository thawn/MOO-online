/**
 * main.html -> galaxy map
 */
var zoomLevel=1;
var submitTimeout = 5;
var storedData = ['planets', 'stars'];
var sliderIDs = ['shipResources', 'defenseResources', 'industryResources', 'ecoResources', 'researchResources'];
var debugString = '&XDEBUG_SESSION_START=ECLIPSE_DBGP';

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
    /*
     * re-draw all stars on the galaxy map.
     * 
     * data: object of the form { 0: {'x':0.56, 'y':0.78,'type':'red', 'id': 0,
     * 'name': 'Altair'}, 1: {...}, ...}
     */
    if (data instanceof Array) {
        $('.star-container').remove();
        data.forEach(function(e) {
            addStar(e.x,e.y,e.type,e.id,e.name,[e.name])});
        refresh();
    }
}

var getStars = function(uids) {
    /*
     * fetch the planets from the server
     * 
     * uids: array of star uids to fetch. If this is empty, all stars are
     * fetched.
     */
    $.post('http://'+ document.domain + '/play.php?action=get_stars', { 'data': {'uids': uids}})
    .done(function(data,textStatus,jqXHR) {
        redrawStars(data);
        getPlanets(uids);
    });    
}

var addPlanetToStar = function(planet) {
    var planets = getPlanetsForStar(planet.star_id);
    if (typeof planets == 'undefined') {
        planets = {};
    }
    planets[planet.id] = planet;
    $('#star'+planet.star_id).data('planets', planets);
}

var getPlanetsForStar = function(starID) {
    return $('#star'+starID).data('planets');
}

var getPlanets = function(uids) {
    /*
     * fetch the planets from the server
     * 
     * uids: array of planet uids to fetch. If this is empty, all planets are
     * fetched.
     */
    $.post('http://'+ document.domain + '/play.php?action=get_planets', { 'data': {'uids': uids}})
    .done(function(data,textStatus,jqXHR) {
        if (data instanceof Array) {
            data.forEach(function(planet) {
                addPlanetToStar(planet);
            });
        }
    })
    .always(function() {
        var data = loadStoredData('planets');
        if (data) {
            for (var id in data) {
                addPlanetToStar(data[id]);
            }
        }
    });    
}

var newGalaxy = function(numStars) {
    /*
     * create a new galaxy with a given number of stars
     * 
     * numStars: int; number of stars that the new galaxy should contain. The
     * actual work is done by the server php script.
     */
    $.post('http://'+ document.domain + '/play.php?action=new_galaxy', { 'data': { 'num_stars': numStars}})
    .done(function(data,textStatus,jqXHR) {
        deleteStoredData();
        redrawStars(data);
        getPlanets();
    });
}

var storeSliderValues = function() {
    /*
     * store slider values from the form for submission
     */
    var planets = getPlanetsForStar($('#parentStarID').val());
    var planetID = $('#planetID').val();
    sliderIDs.forEach(function(slider) {
        planets[planetID][slider] = $('#'+slider).val();
    });
    planets[planetID]['focus'] = $('.focus').attr('for');
    var data = { 'planets': planets };
    storeData(data);
    addPlanetToStar(planets[$('#planetID').val()]);
}

var startSubmitCountdown = function() {
    /*
     * delay the automatic data submission that is triggered by all user input
     * (in realtime mode) by 5 seconds
     */
    submitTimer = 5;
    submitAfterCountdown();
}

var submitAfterCountdown = function(){
    if (submitTimer < 1) {
        submitStoredData();
    } else {
        setTimeout(function() {
            submitTimer -= 1;
            submitAfterCountdown();
        }, 1000);
    }
}

var loadStoredData = function(field) {
    if (localStorage.getItem(field) !== null) {
        return JSON.parse(localStorage.getItem(field));
    } else {
        return false;
    }
}

var storeData = function(data) {
    for (i=0; i < storedData.length; i++) {
        if (data[storedData[i]]) {
            if (localStorage.getItem(storedData[i]) !== null) {
                var existingData = loadStoredData(storedData[i]);
                for (var uid in existingData) {
                    if (!data[storedData[i]][uid]) {
                        data[storedData[i]][uid] = existingData[uid];
                    }
                }
            }
            localStorage.setItem(storedData[i], JSON.stringify(data[storedData[i]]));
        }
    }
}

var submitStoredData = function() {
    var data = {};
    data.data = {};
    for (i=0; i < storedData.length; i++) {
        if (localStorage.getItem(storedData[i]) !== null) {
            data['data'][storedData[i]] = JSON.parse(localStorage.getItem(storedData[i]));
        }
    }
    $.post('http://'+ document.domain + '/play.php?action=store_user_input', data)
    .done(function(data,textStatus,jqXHR) {
        deleteStoredData();
        nextTurn();
    })
    .fail(function(jqXHR) {
        alert(jqXHR.responseText);
    });
}

var deleteStoredData = function() {
    for (i=0; i < storedData.length; i++) {
        localStorage.length;
        localStorage.removeItem(storedData[i]);
    }
}

var resetSliderValues = function(planet) {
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
    $('#planetID').val(planet.id);
    $('#parentStarID').val(planet.star_id);
    $('#currentPopulation').html(planet.population + '/' + planet.max_pop);
    $('#currentIndustry').html('' + planet.industry);
    $('#currentDefense').html('' + planet.defense);
    sliderIDs.forEach(function(slider) {
        $('#'+slider).val(planet[slider]);
    });
    $('.slider-label.focus').removeClass('focus');
    $('#'+planet.focus+'-label').addClass('focus');
}

var adjustSliders = function(sliders, sliderIDs, sum) {
    /*
     * adjust sliders one-by-one in the order given in sliderIDs to make sure
     * that the total sum is exactly 100
     * 
     * sliders: object of the form {'range-element-id':
     * range-element-jquery-object}
     * 
     * sliderIDs: array of range-element-id strings
     * 
     * sum: int; current total sum of all sliders
     */
    var adjust = 100 - sum;
    for (i = 0; i < sliderIDs.length; i++) {
        adjust += Number(sliders[sliderIDs[i]].val());
        if (adjust > 0) {
            sliders[sliderIDs[i]].val(adjust);
            break;
        } else {
            sliders[sliderIDs[i]].val(0);
        }
    }
}

var ensureSliderSum = function(activeSlider, focusSlider, sliders, sum, sliderIDs) {
    /*
     * make sure that the total slider sum is exactly 100. Use two different
     * methods depending on whether the current active slider is also the focus
     * slider
     * 
     * activeSlider: jquery object of the active slider range element
     * 
     * focusSlider: jquery object of the focus slider range element
     * 
     * sliders: object of the form {'range-element-id':
     * range-element-jquery-object}
     * 
     * sliderIDs: array of range-element-id strings
     * 
     * sum: int; current total sum of all sliders
     */
    var activeVal = Number(activeSlider.val());
    delete sliders[activeSlider.attr('id')];
    sliderIDs.splice(sliderIDs.indexOf(activeSlider.attr('id')), 1);
    if (activeSlider.attr('id') == focusSlider.attr('id')) { 
        // proportionally adjust other sliders
        if (sum == activeVal) {
            var distribute = Math.round((100 - activeVal) / sliderIDs.length);
            var newSum = activeVal;
            for (var k in sliders) {
                sliders[k].val(distribute);
                newSum += distribute;
            }
        } else {
            var factor = (100 - activeVal) / (sum - activeVal);
            var newSum = activeVal;
            for (var k in sliders) {
                var curVal = Number(sliders[k].val());
                var newVal = Math.round(curVal * factor);
                sliders[k].val(newVal);
                newSum += newVal;
            }
        }
        // compensate rounding errors
        if (newSum != 100) {
            adjustSliders(sliders, sliderIDs, newSum);
        }
    } else { // first adjust focus slider to compensate, then adjust other
                // sliders one by one
        var focusID = focusSlider.attr('id');
        // re-arrange ID array to make sure the focus slider is adjusted first
        if (sliderIDs.indexOf(focusID) > 0) {
            sliderIDs.splice(sliderIDs.indexOf(focusID), 1);
            sliderIDs.unshift(focusID);    
        }
        adjustSliders(sliders, sliderIDs, sum);
    }
}

var adjustPlanetSliderValues = function(activeSlider) {
    /*
     * callback for the planet slider range elements
     * 
     * activeSlider: jquery object of the active slider range element
     */
    var sliders = {};
    var sliderIDs = [];
    var sum = 0;
    $('#planetInfo').find('input[type="range"]').each(function(){
        var sliderID = $( this ).attr('id');
        sliders[sliderID] = $( this );
        sliderIDs.push(sliderID);
        sum += Number($( this ).val());
    });
    var focusSlider = $('#planetInfo').find('.focus').siblings('input[type=range]');
    ensureSliderSum(activeSlider, focusSlider, sliders, sum, sliderIDs)
}

var nextTurn = function() {
    getPlanets();
}

var refresh = function() {
    /*
     * refresh the galaxy map
     */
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
                resetSliderValues(planet);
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
    $('#starControls').addClass('d-none');
    $('#controlColumn').removeClass('d-md-block');
    $('#mapColumn').removeClass('col-md-9');
}
var showStarControls = function(){
    $('#starControls').removeClass('d-none');
    $('#controlColumn').addClass('d-md-block');
    $('#mapColumn').addClass('col-md-9');
}
$(function (){
    hideStarControls();
    getStars();
	$('.slider-label').click(function() {
		$('.slider-label.focus').removeClass('focus');
		$(this).addClass('focus');
		storeSliderValues();
	});
	$('#planetInfo').find('input[type="range"]').change(function(){
	    adjustPlanetSliderValues($(this));
	    storeSliderValues();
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
    $('#newGalaxy').click(function(e) {
        newGalaxy($('#numStars').val());
        e.preventDefault();
    });
	$('#endTurn').click(function(e) {
	    submitStoredData();
	    e.preventDefault();
	});
    $('[data-toggle="tooltip"]').tooltip();
});