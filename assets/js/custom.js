/**
 * main.html -> galaxy map
 */
var zoomLevel=1;
var submitTimeout = 5;
var storedData = ['players', 'planets', 'stars']
var storedDataReadOnly = ['planet_specials'];
var sliderIDs = ['shipResources', 'defenseResources', 'industryResources', 'ecoResources', 'researchResources'];
var debugString = '&XDEBUG_SESSION_START=ECLIPSE_DBGP';
var currentPlayer = 1;

/**@todo fix bug that causes only one homeworld to remember slider settings for next turn */

/**
 * Get player info from server and store in localStorage.
 */
var getGameData = function(callback) {
    $.post('http://'+ document.domain + '/play.php?action=get_game_data')
    .done(function(data,textStatus,jqXHR) {
        storeData(data);
        if (typeof callback === "function") {
            callback();
        }
    });    
}

/**
 * Draws a star on the galaxy map
 * 
 * @param {Object}
 *            star object of the form { "id": Numeric id of the star. "x":
 *            Number between 0 and 1, normalized x coordinate where the star
 *            should appear on the galaxy map. "y": Number between 0 and 1,
 *            normalized y coordinate where the star should appear on the galaxy
 *            map. "type:" Type of the star. One of: red-dwarf, red, orange,
 *            yellow, white, blue, neutron, blackhole. "name": string name of
 *            the star.
 * @return void
 */
var addStar = function(star) {
	if (star.x < 0 || star.x > 1 || star.y < 0 || star.y > 1) {
		throw "Coordinates must be given as normalized values between 0 and 1. For example, a star in the center of the map would have the coordinates 0.5 0.5";
	}
	var viewBox = $('#galaxy-map').attr('viewBox').split(' ');
	var width = Number(viewBox[2]), height = Number(viewBox[3]);
	$('#galaxy-map').append('<g id="star' + star.id + '" class="star-container" data-star-name="' + 
	        star.name+'" data-star-id="'+star.id+'" data-star-type="' + star.type + '" transform="translate(' + width * star.x +' ' + height * star.y +')"><use class="star star-' + star.type + '" xlink:href="#star" /></g>');
}

/**
 * re-draw all stars on the galaxy map.
 * 
 * @param {Object}
 *            data Object of the form { 0: {'x':0.56, 'y':0.78,'type':'red',
 *            'id': 0, 'name': 'Altair'}, 1: {...}, ...}.
 * @return void
 */
var redrawStars = function(data) {
    if (data instanceof Array) {
        $('.star-container').remove();
        data.forEach(function(e) {
            addStar(e)});
    }
    getPlanets();
}

/**
 * fetch the planets from the server
 * 
 * @param {Array}
 *            uids Array of star uids to fetch. If this is empty, all stars are
 *            fetched.
 */
var getStars = function(uids) {
    $.post('http://'+ document.domain + '/play.php?action=get_stars', { 'data': {'uids': uids}})
    .done(function(data,textStatus,jqXHR) {
        redrawStars(data);
    });    
}

/**
 * Add a planet to its parent star.
 * 
 * @param {Object}
 *            planet Object of the form {"id":5, "star_id": 15, "Name":
 *            "Altair", "environment": "barren", "size": "medium", "special":
 *            "none", "max_pop": 100, "owner_id": null, "industry": 0,
 *            "population": 0, "pop_growth": 0, "research": 0, "defense": 0,
 *            "gdp": 0, "focus": "industryResources", "shipResources": 0,
 *            "defenseResources": 0, "industryResources": 100, "ecoResources":
 *            0, "researchResources": 0}
 * @return void
 */
var addPlanetToStar = function(planet) {
    var planets = getPlanetsForStar(planet.star_id);
    if (typeof planets == 'undefined') {
        planets = {};
    }
    planets[planet.id] = planet;
    $('#star'+planet.star_id).data('planets', planets);
}

/**
 * Add labels to stars.
 */
var addStarLabels = function() {
    $('.star-container').each(function() {
        var star = { 'id': $(this).attr('data-star-id'), 'name': $(this).attr('data-star-name'), 'type': $(this).attr('data-star-type') };
        var planets = getPlanetsForStar(star.id);
        var systemSVGWidth = 500
        var systemSVG = ['<svg id="solarSystem" width="100%" viewBox="0 0 ', systemSVGWidth, ' 100"style="background-color: black;">'];
        systemSVG.push('<image x="00" y="00" width="50" height="100" xlink:href="http://' + document.domain + '/assets/images/stars/' + star.type + '.jpg" />');
        var svgX = 70;
        var planetSizes = {
                'tiny': 30,
                'small': 50,
                'medium': 65,
                'large': 80,
                'huge': 100};
        var assembledLabel = '<text class="map-label" y="38" filter="url(#text-bg)">';
        if (planets) {
            var numPlanets = Object.keys(planets).length;
            systemSVGWidth = (numPlanets + 0.7) * 120;
            if (systemSVGWidth < 500) {systemSVGWidth = 500;}
            systemSVG[1] = systemSVGWidth;
            var owners = [];
            var environments = [];
            var specials = [];
            var size = 80;
            var y = Math.floor((100 - size) / 2);
            for (var id in planets) {
                if (planets[id]['owner_id']) {
                    owners.push(planets[id]['owner_id']);
                }
                size = planetSizes[planets[id]['size']];
                y =  y = Math.floor((100 - size) / 2);
                systemSVG.push('<image x="' + svgX + '" y="' + y + '" width="' + size + '" height="' + size + '" xlink:href="http://' + document.domain + '/assets/images/planets/' + planets[id]['environment'] + '.jpg" />');
                svgX += 110;
                environments.push( planets[id]['environment'] );
                specials = specials.concat(planets[id]['special'].split(',').filter(function(item) { return (item!='none' && specials.indexOf(item) < 0); }));            
            }
            var numOwners = owners.length;
            assembledLabel += '<tspan class="star-name" x="9.6504431">';
            if (numOwners) {
                var players = loadStoredData('players');
                var numChars = Math.floor(star.name.length / numOwners);
                var re = new RegExp('.{1,' + numChars + '}', 'g');
                var label = star.name.match(re);
                var i;
                for (i = 0; i < numOwners; i++) {
                    assembledLabel += '<tspan fill="' + players[owners[i] - 1]['color'] + '">' + label[i] + '</tspan>';
                }
                if (i < label.length) {
                    assembledLabel = assembledLabel.substring(0, assembledLabel.length - 8);
                    while (i < label.length) {
                        assembledLabel += label[i];
                        i++;
                    }
                    assembledLabel += '</tspan>';
                }

            } else {
                assembledLabel += star.name;
            }
            assembledLabel += '</tspan>';
            assembledLabel += '<tspan class="environments d-none" x="9.6504431" dy="15">';
            for (var i = 0; i < environments.length; i++) {
                assembledLabel += '<tspan class="' + environments[i] + '">' + environments[i] + ' </tspan>';
            }
            assembledLabel += '</tspan>';
            if (specials) {
                assembledLabel += '<tspan class="specials d-none" x="9.6504431" dy="15">';
                for (var i = 0; i < specials.length; i++) {
                    assembledLabel += '<tspan class="' + specials[i] + '">' + specials[i] + ' </tspan>';
                }
                assembledLabel += '</tspan>'
            }
        } else {
            assembledLabel += '<tspan class="star-name" x="9.6504431">' + star.name + '</tspan>';
        }
        assembledLabel += '</text>';
        systemSVG.push('</svg>');
        $(this).find('.star').attr('data-system-svg', systemSVG.join());
        $(this).append(assembledLabel);
    });
}

/**
 * Get the planet data for a star.
 * 
 * The planet data is stored within the star's svg element.
 * 
 * @param {number}
 *            starID ID of the star.
 * @return {Object} of the form: { 5: {"id":5, "star_id": 15, "Name": "Altair",
 *         "environment": "barren", "size": "medium", "special": "none",
 *         "max_pop": 100, "owner_id": null, "industry": 0, "population": 0,
 *         "pop_growth": 0, "research": 0, "defense": 0, "gdp": 0, "focus":
 *         "industryResources", "shipResources": 0, "defenseResources": 0,
 *         "industryResources": 100, "ecoResources": 0, "researchResources": 0},
 *         6: {...} }.
 */
var getPlanetsForStar = function(starID) {
    return $('#star'+starID).data('planets');
}

/**
 * Fetch the planets from the server.
 * 
 * Adds each planet to its respective star's svg element.
 * 
 * @param {Array}
 *            uids array of planet uids to fetch. If this is empty, all planets
 *            are fetched.
 * @return void
 */
var getPlanets = function(uids, callback) {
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
        addStarLabels();
        refresh();
        if (typeof callback === "function") {
            callback();
        }
    });    
}

/**
 * Create a new galaxy with a given number of stars.
 * 
 * @param {number}
 *            numStars number of stars that the new galaxy should contain. The
 *            actual work is done by the server php script.
 * @return void
 */
var newGalaxy = function(numStars) {
    $.post('http://'+ document.domain + '/play.php?action=new_galaxy', { 'data': { 'num_stars': numStars}})
    .done(function(data,textStatus,jqXHR) {
        deleteStoredData();
        localStorage.removeItem('selected_planets');
        getGameData();
        redrawStars(data);
    });
}

/**
 * Store slider values from the planet control form for submission.
 */
var storeSliderValues = function() {
    var planets = getPlanetsForStar($('#parentStarID').val());
    var planetID = $('#planetID').val();
    sliderIDs.forEach(function(slider) {
        planets[planetID][slider] = $('#'+slider).val();
    });
    planets[planetID]['focus'] = $('.focus').attr('for');
    var data = { 'planets': planets };
    storeData(data);
    projectGrowth(planets[planetID]);
    addPlanetToStar(planets[planetID]);
}

/**
 * delay the automatic data submission that is triggered by all user input (in
 * realtime mode) by 5 seconds.
 */
var startSubmitCountdown = function() {
    submitTimer = 5;
    submitAfterCountdown();
}

/**
 * Automatically submit data after 5 seconds. (Only used in realtime mode).
 */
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

/**
 * Load data from localStorage.
 * 
 * @param {string}
 *            field Name of field that should be loaded.
 */
var loadStoredData = function(field) {
    if (localStorage.getItem(field) !== null) {
        return JSON.parse(localStorage.getItem(field));
    } else {
        return false;
    }
}

/**
 * Store data in localStorage.
 * 
 * Only fields defined in the storedData array are stored.
 * 
 * @param {Object}
 *            data Data to be stored. Objec of the form {"fieldName": {data to
 *            be stored}, "otherFieldName": {more data to be stored}}.
 */
var storeData = function(data) {
    var store = storedData.concat(storedDataReadOnly);
    for (i=0; i < store.length; i++) {
        if (data[store[i]]) {
            if (localStorage.getItem(store[i]) !== null) {
                var existingData = loadStoredData(store[i]);
                for (var uid in existingData) {
                    if (!data[store[i]][uid]) {
                        data[store[i]][uid] = existingData[uid];
                    }
                }
            }
            localStorage.setItem(store[i], JSON.stringify(data[store[i]]));
        }
    }
}

/**
 * Submit stored data to the server and delete the local copy on success.
 */
var submitStoredData = function(callback) {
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
        if (typeof callback === "function") {
            callback();
        }
    })
    .fail(function(jqXHR) {
        alert(jqXHR.responseText);
    });
}

/**
 * Delete data stored in localStorage.
 */
var deleteStoredData = function() {
    for (i=0; i < storedData.length; i++) {
        localStorage.removeItem(storedData[i]);
    }
}

/**
 * set the values of the planet control sliders
 * 
 * @param {Object}
 *            planet object of the form: { 5: {"id":5, "star_id": 15, "Name":
 *            "Altair", "environment": "barren", "size": "medium", "special":
 *            "none", "max_pop": 100, "owner_id": null, "industry": 0,
 *            "population": 0, "pop_growth": 0, "research": 0, "defense": 0,
 *            "gdp": 0, "focus": "industryResources", "shipResources": 0,
 *            "defenseResources": 0, "industryResources": 100, "ecoResources":
 *            0, "researchResources": 0}, 6: {...} }.
 * @return void
 */
var resetSliderValues = function(planet) {
    $('#planetID').val(planet.id);
    $('#parentStarID').val(planet.star_id);
    $('#currentPopulation').html(Math.round(planet.population * 100) / 100 + '/' + planet.max_pop);
    $('#currentIndustry').html('' + Math.round(planet.industry * 100) / 100);
    $('#currentPollution').html('' + Math.round(planet.pollution * 100) / 100);
    $('#currentDefense').html('' + Math.round(planet.defense * 100) / 100);
    sliderIDs.forEach(function(slider) {
        $('#'+slider).val(planet[slider]);
    });
    $('.slider-label.focus').removeClass('focus');
    $('#'+planet.focus+'-label').addClass('focus');
}

/**
 * adjust sliders one-by-one in the order given in sliderIDs to make sure that
 * the total sum is exactly 100
 * 
 * @param {Object}
 *            sliders object of the form {'range-element-id': int1,
 *            'range-element-2-id: int2, ...}.
 * @param {Array}
 *            sliderIDs array of slider id strings.
 * @param {number}
 *            sum current total sum of all sliders.
 * @return {Array} sliders Array of slider value integers.
 */
var adjustSliders = function(sliders, sliderIDs, sum) {
    var adjust = 100 - sum;
    for (var i = 0; i < sliderIDs.length; i++) {
        adjust += sliders[sliderIDs[i]];
        if (adjust > 0) {
            sliders[sliderIDs[i]] = adjust;
            break;
        } else {
            sliders[sliderIDs[i]] = 0;
        }
    }
    return sliders;
}

/**
 * Make sure that the total slider sum is exactly 100.
 * 
 * Uses two different methods depending on whether the current active slider is
 * also the focus slider.
 * 
 * @param {string}
 *            activeSlider id string of active slider range element.
 * @param {string}
 *            focusSlider id string of focus slider range element.
 * @param {Object}
 *            sliders object of the form {'range-element-id': int1,
 *            'range-element-2-id: int2, ...}.
 * @param {number}
 *            sum current total sum of all sliders.
 * @return {Array} sliders Array of slider value integers.
 */
var ensureSliderSum = function(activeSlider, focusSlider, sliders, sum) {
    var activeVal = sliders[activeSlider];
    delete sliders[activeSlider];
    var sIDs = Object.keys(sliders);
    if (activeSlider == focusSlider) { 
        // proportionally adjust other sliders
        if (sum == activeVal) {
            var distribute = Math.round((100 - activeVal) / sIDs.length);
            var newSum = activeVal;
            for (var k in sliders) {
                sliders[k] = distribute;
                newSum += distribute;
            }
        } else {
            var factor = (100 - activeVal) / (sum - activeVal);
            var newSum = activeVal;
            for (var k in sliders) {
                var curVal = sliders[k];
                var newVal = Math.round(curVal * factor);
                sliders[k] = newVal;
                newSum += newVal;
            }
        }
        // compensate rounding errors
        if (newSum != 100) {
            sliders = adjustSliders(sliders, sIDs, newSum);
        }
    } else { // first adjust focus slider to compensate, then adjust other
             // sliders one by one
        // re-arrange ID array to make sure the focus slider is adjusted first
        if (sIDs.indexOf(focusSlider) > 0) {
            sIDs.splice(sIDs.indexOf(focusSlider), 1);
            sIDs.unshift(focusSlider);    
        }
        sliders = adjustSliders(sliders, sIDs, sum);
    }
    return sliders;
}

/**
 * callback for the planet slider range elements
 * 
 * @param {jQuery}
 *            activeSlider jquery object of the active slider range element.
 */
var adjustPlanetSliderValues = function(activeSlider) {
    var sliders = {};
    var sum = 0;
    $('#planetInfo').find('input[type="range"]').each(function(){
        var sliderID = $( this ).attr('id');
        sliders[sliderID] = Number($( this ).val());
        sum += sliders[sliderID];
    });
    var focusSlider = $('#planetInfo').find('.focus').siblings('input[type=range]').attr('id');
    sliders = ensureSliderSum(activeSlider.attr('id'), focusSlider, sliders, sum);
    for (var k in sliders) {
        $('#' + k).val(sliders[k]);
    }
}

var calculatePopulationGrowth = function(pop, growth, maxPop){
    if (pop < maxPop) {
        newPop = pop + pop * growth;
        if (newPop < 0.8 * maxPop) {
            pop = newPop;
        } else {
            pop += (maxPop - pop) * growth * 3 + growth * maxPop / 10;
        }
        if (pop > maxPop) {
            pop = maxPop;
        }
    } else if (pop > maxPop) {
        pop -= 0.05 + (pop - maxPop) / 2;
        if (pop < maxPop) {
            pop = maxPop;
        }
    }
    if (pop < 0.1) {
        pop = 0.1;
    }
    return pop;
}

/**
 * project growth for next turn.
 * 
 * @param {Object}
 *            planet object of the form: { 5: {"id":5, "star_id": 15, "Name":
 *            "Altair", "environment": "barren", "size": "medium", "special":
 *            "none", "max_pop": 100, "owner_id": null, "industry": 0,
 *            "population": 0, "pop_growth": 0, "research": 0, "defense": 0,
 *            "gdp": 0, "focus": "industryResources", "shipResources": 0,
 *            "defenseResources": 0, "industryResources": 100, "ecoResources":
 *            0, "researchResources": 0}, 6: {...} }.
 */
var projectGrowth = function(planet) {
    var players = loadStoredData('players');
    var player = players[currentPlayer];
    var stats = JSON.parse(planet.stats);
    var shipProduction = 0, defenseGrowth = 0, industryGrowth = 0, popGrowth = 0, pollutionGrowth = 0, researchNextTurn = 0;
    if (!jQuery.isEmptyObject(stats)) {
        var shipProduction = planet['shipResources'] / 100 * stats['current_gdp'] * stats['bonus']['industry'];
        var defenseGrowth = planet['defenseResources'] / 100 * stats['current_gdp'] * stats['bonus']['industry'] / player['defense_cost'];
        var industryGrowth = planet['industryResources'] / 100 * stats['current_gdp'] * stats['bonus']['industry'] / player['industry_cost'];
        var pollution = Number(planet['pollution']);
        var remainingEco = planet['ecoResources'] / 100 * stats['current_gdp'] - stats['clean_eco_cost'];
        var projectedPop = Number(planet['population']);
        if (remainingEco > 0) {
            /** @todo: terraforming */
            var popgrowthEco = remainingEco;
            if (pollution > 0) {
                popgrowthEco -= pollution;
                if (popgrowthEco < 0) {
                    popgrowthEco = 0;
                }
                pollution -= remainingEco;
                if (pollution < 0) {
                    pollution = 0;
                }
            }
            projectedPop += popgrowthEco / player['additional_pop_cost'];
        } else {
            pollution += Math.abs(remainingEco);
        }
        var effectiveMaxPop = planet['max_pop'] - pollution / 10;
        if ( effectiveMaxPop < 0.1 ) {
            effectiveMaxPop = 0.1;
        }
        projectedPop = calculatePopulationGrowth( projectedPop, Number(stats['bonus']['pop_growth']), effectiveMaxPop );
        var pollutionGrowth = pollution - planet['pollution'];
        var popGrowth = projectedPop - planet['population'];
        if (popGrowth >= 0) {
            var popClass = "text-success";
        } else {
            var popClass = "text-danger";
        }
        if (pollutionGrowth > 0) {
            var polClass = "text-danger";
        } else {
            var polClass = "text-success";
        }
        var researchNextTurn = planet['researchResources'] / 100 * stats['current_gdp'] * stats['bonus']['research'];
    } 
    $('#defenseGrowth').html('+' + Math.round(defenseGrowth * 100) / 100 + '/turn');
    $('#industryGrowth').html('+' + Math.round(industryGrowth * 100) / 100 + '/turn');
    $('#populationGrowth').html('<i class="fa fa-user-plus"></i>' + Math.round(popGrowth * 100) / 100 + '/turn');
    $('#populationGrowth').removeClass().addClass(popClass);
    $('#pollutionGrowth').html(Math.round(pollutionGrowth * 100) / 100 + '/turn');
    $('#pollutionGrowth').prepend($('#pollutionIcon').clone());
    $('#pollutionGrowth').removeClass().addClass(polClass);
    $('#shipProduction').html(Math.round(shipProduction * 100) / 100 + ' bc/turn');
    $('#researchNextTurn').html(Math.round(researchNextTurn * 100) / 100 + ' bc/turn');
}

/**
 * proceed to the next turn.
 */
var nextTurn = function() {
    $.post('http://'+ document.domain + '/play.php?action=next_turn', {})
    .done(function(data,textStatus,jqXHR) {
        getGameData();
        getPlanets('', function() {
            $('.planet-tab, .active').click();
        });
    })
    .fail(function(jqXHR) {
        alert(jqXHR.responseText);
    });
}

/**
 * stores a list of selected planets in localStorage
 * 
 * @param {int} starID the id of the parent star for the selected planet.
 * @param {int} planetID the id of the selected planet.
 */
var rememberSelectedPlanet = function(starID, planetID) {
    var selectedPlanets = {};
    if (localStorage.getItem('selected_planets') !== null) {
        selectedPlanets = JSON.parse(localStorage.getItem('selected_planets'));
    }
    selectedPlanets[starID] = planetID;
    localStorage.setItem('selected_planets', JSON.stringify(selectedPlanets));
}

/**
 * get the selected planet for a star from the list of selected planets stored in localstorage.
 * 
 * @param {int} starID the id of the selected star
 * @return {int,null} returns the id of the selected planet if it is found in localstorage. Returns null if the star has not been visited before.
 */
var getSelectedPlanet = function(starID) {
    var selectedPlanets = {};
    if (localStorage.getItem('selected_planets') !== null) {
        selectedPlanets = JSON.parse(localStorage.getItem('selected_planets'));
    }
    if (selectedPlanets[starID]) {
        return selectedPlanets[starID];
    } else {
        return null;
    }
}

/**
 * Refresh the galaxy map.
 */
var refresh = function() {
    var planetData = {};
    $('.star-container').each(function(){
        planetData[$(this).data('starId')] = $(this).data('planets');
    });
    $("#map-container").html($("#map-container").html());
    for (var starId in planetData) {
        $('#star' + starId).data('planets', planetData[starId]);
    }
    $('.star').click(function() {
        $('.star.active').removeClass('active');
        $(this).addClass('active');
        $('#starName').html($(this).parent().attr('data-star-name'));
        $('#solarSystemContainer').html($(this).attr('data-system-svg'));
        var starID = $(this).parent().attr('data-star-id');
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
                rememberSelectedPlanet(planet.star_id, planet.id);
                projectGrowth(planet);
            });
            var selectedPlanet = getSelectedPlanet(starID);
            if (selectedPlanet) {
                $('#planetTab' + selectedPlanet).click();
            } else {
                $('#selectPlanet').children(":first").children(":first").click();
            }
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

/**
 * Hide star controls.
 */
var hideStarControls = function(){
    $('#starControls').addClass('d-none');
    $('#controlColumn').removeClass('d-md-block');
    $('#mapColumn').removeClass('col-md-9');
}

/**
 * Show star controls.
 */
var showStarControls = function(){
    $('#starControls').removeClass('d-none');
    $('#controlColumn').addClass('d-md-block');
    $('#mapColumn').addClass('col-md-9');
}

/**
 * Code to be executed on page load.
 */
$(function (){
    getGameData();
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
	    submitStoredData(function() {
	        nextTurn();
	    });
	    e.preventDefault();
	});
    $('[data-toggle="tooltip"]').tooltip();
});