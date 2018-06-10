/**
 * main.html -> galaxy map
 */
"use strict";
var zoomLevel=1;
var debugString = '&XDEBUG_SESSION_START=ECLIPSE_DBGP';
var currentPlayer = 1;

class Players {
    constructor(data) {
        this.player = data.player[Object.keys(data.player)[0]];
        this.opponents = data.opponents;
        this.players = Object.assign({}, data.player, data.opponents);
    }
}

class Stars {
    /**
     * fetch the stars from the server
     * 
     * @param {Array}
     *            uids Array of star objects of the form [{ "id": Numeric id of
     *            the star. "x": Number between 0 and 1, normalized x coordinate
     *            where the star should appear on the galaxy map. "y": Number
     *            between 0 and 1, normalized y coordinate where the star should
     *            appear on the galaxy map. "type:" Type of the star. One of:
     *            red-dwarf, red, orange, yellow, white, blue, neutron,
     *            blackhole. "name": string name of the star}].
     */
    constructor(data) {
        if (data instanceof Array) {
            $('.star-container').remove();
            data.forEach(function(star) {
                if (star.x < 0 || star.x > 1 || star.y < 0 || star.y > 1) {
                    throw "Coordinates must be given as normalized values between 0 and 1. For example, a star in the center of the map would have the coordinates 0.5 0.5";
                }
                var viewBox = $('#galaxy-map').attr('viewBox').split(' ');
                var width = Number(viewBox[2]), height = Number(viewBox[3]);
                $('#galaxy-map').append('<g id="star' + star.id + '" class="star-container" data-star-name="' + star.name+'" data-star-id="'+star.id+'" data-star-type="' + star.type + '" transform="translate(' + width * star.x +' ' + height * star.y +')"><use class="star star-' + star.type + '" xlink:href="#star" /></g>');
            });
        }
    }
}// class Stars

/**
 * Planets class stores a list of curent player's planets and explored planets
 * {'owned': array of owned planet ids, 'explored': array of owned planet ids,
 * 'planets': {'id': planet data, 'id2': planet2 data,...}, ...planet related
 * functions...}
 */
class Planets {
    constructor(data, players, storage) {
        this.sliderIDs = ['shipResources', 'defenseResources', 'industryResources', 'ecoResources', 'researchResources'];
        this.player = players.player;
        if (data['owned']) {
            this.owned = data['owned'];
            this.explored = data['explored'];
            this.owned = [];
            for (var id in data['owned']) {
                data['owned'][id] = this.autoAdjustSliders(data['owned'][id], storage);
                this.owned.push(id);
            }
            this.explored = [];
            for (var id in data['explored']) {
                this.explored.push(id);
            }
            this.planets = Object.assign({}, data['explored'], data['owned']);
            for (var id in this.planets) {
                this.addPlanetToStar(id, this.planets[id].name, this.planets[id].star_id);
            }
        }
        var data = storage.loadStoredData('planets');
        if (data) {
            for (var id in data) {
                this.planets[id] = data[id];
                this.addPlanetToStar(id, data[id].name, data[id].star_id);
            }
        }
        this.addStarLabels(players.players);
        this.refresh();
    }

    /**
     * Add a planet to its parent star.
     * 
     * @param {Object}
     *            planet Object of the form {"id":5, "star_id": 15, "Name":
     *            "Altair", "environment": "barren", "size": "medium",
     *            "special": "none", "max_pop": 100, "owner_id": null,
     *            "industry": 0, "population": 0, "pop_growth": 0, "research":
     *            0, "defense": 0, "gdp": 0, "focus": "industryResources",
     *            "shipResources": 0, "defenseResources": 0,
     *            "industryResources": 100, "ecoResources": 0,
     *            "researchResources": 0}
     * @return void
     */
    addPlanetToStar(planetId, planetName, starId) {
        var planets = this.getPlanetIDsForStar(starId);
        if (typeof planets === 'undefined') {
            planets = {};
        }
        planets[planetId] = planetName;
        $('#star'+starId).data('planets', planets);
    }

    /**
     * Get the planet ids for a star.
     * 
     * The planet ids are stored within the star's svg element.
     * 
     * @param {number}
     *            starID ID of the star.
     * @return {Object} of the form: { 5: 5, 7:7, ... }.
     */
    getPlanetIDsForStar(starID) {
        return $('#star'+starID).data('planets');
    }
     
    /**
     * Get the planet objects for a star.
     * 
     * The planet ids are stored within the star's svg element.
     * 
     * @param {number}
     *            starID ID of the star.
     * @return {Object} of the form: { 5: 5, 7:7, ... }.
     */
    getPlanetObjectsForStar(starID) {
        var planetIDs = this.getPlanetIDsForStar(starID);
        var planetObjects = {};
        for (var key in planetIDs) {
            planetObjects[key] = this.planets[key];
        }
        return planetObjects;
    }

    /**
     * set the values of the planet control sliders
     * 
     * @param {Object}
     *            planet object of the form: { 5: {"id":5, "star_id": 15,
     *            "Name": "Altair", "environment": "barren", "size": "medium",
     *            "special": "none", "max_pop": 100, "owner_id": null,
     *            "industry": 0, "population": 0, "pop_growth": 0, "research":
     *            0, "defense": 0, "gdp": 0, "focus": "industryResources",
     *            "shipResources": 0, "defenseResources": 0,
     *            "industryResources": 100, "ecoResources": 0,
     *            "researchResources": 0}, 6: {...} }.
     * @return void
     */
    resetSliderValues(planetId) {
        var planet = this.planets[planetId];
        $('#planetID').val(planet.id);
        $('#parentStarID').val(planet.star_id);
        $('#currentPopulation').html(Math.round(planet.population * 100) / 100 + '/' + planet.max_pop);
        $('#currentIndustry').html('' + Math.round(planet.industry * 100) / 100);
        $('#currentPollution').html('' + Math.round(planet.pollution * 100) / 100);
        $('#currentDefense').html('' + Math.round(planet.defense * 100) / 100);
        this.sliderIDs.forEach(function(slider) {
            $('#'+slider).val(planet[slider]);
        });
        $('.slider-label.focus').removeClass('focus');
        $('#'+planet.focus+'-label').addClass('focus');
    }

    /**
     * adjust sliders one-by-one in the order given in sliderIDs to make sure
     * that the total sum is exactly 100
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
    static adjustSliders(sliders, sIDs, sum) {
        var adjust = 100 - sum;
        for (var i = 0; i < sIDs.length; i++) {
            adjust += sliders[sIDs[i]];
            if (adjust > 0) {
                sliders[sIDs[i]] = adjust;
                break;
            } else {
                sliders[sIDs[i]] = 0;
            }
        }
        return sliders;
    }

    /**
     * Make sure that the total slider sum is exactly 100.
     * 
     * Uses two different methods depending on whether the current active slider
     * is also the focus slider.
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
    static ensureSliderSum(activeSlider, focusSlider, sliders, sum = -1) {
         if (sum < 0) {
             sum = 0;
             for (var k in sliders) {
                 sum += sliders[k];
             }
         }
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
                 sliders = Planets.adjustSliders(sliders, sIDs, newSum);
             }
         } else { // first adjust focus slider to compensate, then adjust
                    // other
                  // sliders one by one
             // re-arrange ID array to make sure the focus slider is adjusted
                // first
             if (sIDs.indexOf(focusSlider) > 0) {
                 sIDs.splice(sIDs.indexOf(focusSlider), 1);
                 sIDs.unshift(focusSlider);    
             }
             sliders = Planets.adjustSliders(sliders, sIDs, sum);
         }
         sliders[activeSlider] = activeVal;
         return sliders;
    }

    /**
     * callback for the planet slider range elements
     * 
     * @param {jQuery}
     *            activeSlider jquery object of the active slider range element.
     */
    static adjustPlanetSliderValues(activeSlider) {
         var sliders = {};
         var sum = 0;
         $('#planetInfo').find('input[type="range"]').each(function(){
             var sliderID = $( this ).attr('id');
             sliders[sliderID] = Number($( this ).val());
             sum += sliders[sliderID];
         });
         var focusSlider = $('#planetInfo').find('.focus').siblings('input[type=range]').attr('id');
         sliders = Planets.ensureSliderSum(activeSlider.attr('id'), focusSlider, sliders, sum);
         for (var k in sliders) {
             $('#' + k).val(sliders[k]);
         }
    }
     
    /**
     * automatically adjust planet sliders to manage pollution, to not waste
     * resources once planet population and industry maxima are reached.
     */
    autoAdjustSliders(planet, storage) {
         var growth = this.calculateProjectedGrowth(planet);
         var stats = JSON.parse(planet.stats);
         /**
             * @todo account for terraforming when calculating
             *       recommendedEcoSliderValue
             */
         var recommendedEcoSliderValue = ( Number(planet['pollution']) * this.player['waste_cost'] + stats['clean_eco_cost'] ) / stats['current_gdp'] * 100;
         if ( recommendedEcoSliderValue > 100 ) {
             recommendedEcoSliderValue = 100;
         }
         var sliders = {};
         for (var i = 0; i < this.sliderIDs.length; i++) {
             sliders[this.sliderIDs[i]] = Number(planet[this.sliderIDs[i]]);
         }
         var message = '';
         var store = false;
         if (planet['industry'] >= stats['max_industry'] && Number(planet['population']) >= Number(planet['max_pop'])) {
             sliders['researchResources'] = sliders['industryResources'];
             sliders['industryResources'] = 0;
             sliders = Planets.ensureSliderSum('industryResources', planet.focus, sliders);
             if (planet.focus == 'industryResources') {
                 planet.focus = 'researchResources';
             }
         } else if (planet['industry'] >= stats['max_industry'] ) {
             sliders['industryResources'] = 0;
             sliders = Planets.ensureSliderSum('industryResources', planet.focus, sliders);
             message += '';
             store = true;
         }
         if (planet['ecoResources'] < recommendedEcoSliderValue || Number(planet['population']) >= Number(planet['max_pop'])) {
             sliders['ecoResources'] = Math.ceil(recommendedEcoSliderValue);
             sliders = Planets.ensureSliderSum('ecoResources', planet.focus, sliders);
             store = true;
         }
         for (var k in sliders) {
             planet[k] = sliders[k];
         }
         if (store) {
             var planets = this.getPlanetObjectsForStar(planet.star_id);
             if (typeof planets == 'undefined') {
                 planets = {};
             }
             planets[planet.id] = planet;
             storage.storeData({ 'planets' : planets });
         }
         return planet;
    }

    /**
     * calculates population growth
     * 
     * @param {float}
     *            pop current population
     * @param {float}
     *            growth population growth factor
     * @param {float}
     *            maxPop maximum population of planet
     * @returns {float} increased population
     */
    static calculatePopulationGrowth(pop, growth, maxPop){
         if (pop < maxPop) {
             var newPop = pop + pop * growth;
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
     *            planet object of the form: { 5: {"id":5, "star_id": 15,
     *            "Name": "Altair", "environment": "barren", "size": "medium",
     *            "special": "none", "max_pop": 100, "owner_id": null,
     *            "industry": 0, "population": 0, "pop_growth": 0, "research":
     *            0, "defense": 0, "gdp": 0, "focus": "industryResources",
     *            "shipResources": 0, "defenseResources": 0,
     *            "industryResources": 100, "ecoResources": 0,
     *            "researchResources": 0}, 6: {...} }.
     * @returns object growth = { 'shipProduction': 0, 'defenseGrowth' : 0,
     *          'industryGrowth' : 0, 'pollutionGrowth' : 0, 'populationGrowth' :
     *          0, 'researchNextTurn' : 0, 'cleanEco' : 0 }
     */
    calculateProjectedGrowth(planet) {
        var stats = JSON.parse(planet.stats);
        var growth = {
                'shipProduction': 0,
                'defenseGrowth' : 0,
                'industryGrowth' : 0,
                'pollutionGrowth' : 0,
                'populationGrowth' : 0,
                'researchNextTurn' : 0
        }
        if (!jQuery.isEmptyObject(stats)) {
            growth = {
                    'shipProduction': planet['shipResources'] / 100 * stats['current_gdp'] * stats['bonus']['industry'],
                    'defenseGrowth' : planet['defenseResources'] / 100 * stats['current_gdp'] * stats['bonus']['industry'] / this.player['defense_cost'],
                    'industryGrowth' : planet['industryResources'] / 100 * stats['current_gdp'] * stats['bonus']['industry'] / this.player['industry_cost'],
                    'researchNextTurn' : planet['researchResources'] / 100 * stats['current_gdp'] * stats['bonus']['research']
            }
            var remainingEco = planet['ecoResources'] / 100 * stats['current_gdp'] - stats['clean_eco_cost'];
            var projectedPop = Number(planet['population']);
            var pollution = Number(planet['pollution']);
            if (remainingEco > 0) {
                /** @todo: terraforming */
                var popgrowthEco = remainingEco;
                if (pollution > 0) {
                    popgrowthEco -= pollution;
                    if (popgrowthEco < 0) {
                        popgrowthEco = 0;
                    }
                    pollution -= remainingEco / this.player['waste_cost'];
                    if (pollution < 0) {
                        pollution = 0;
                    }
                }
                projectedPop += popgrowthEco / this.player['additional_pop_cost'];
            } else {
                pollution += Math.abs(remainingEco) * this.player['waste'];
            }
            var effectiveMaxPop = planet['max_pop'] - pollution / 10;
            if ( effectiveMaxPop < 0.1 ) {
                effectiveMaxPop = 0.1;
            }
            projectedPop = Planets.calculatePopulationGrowth( projectedPop, Number(stats['bonus']['pop_growth']), effectiveMaxPop );
            growth['pollutionGrowth'] = pollution - planet['pollution'];
            growth['populationGrowth'] = projectedPop - planet['population'];
        }
        return growth;
    }

    showPlanetGrowth(planetID) {
        var growth = this.calculateProjectedGrowth(this.planets[planetID]);
        if (growth['populationGrowth'] >= 0) {
            var popClass = "text-success";
        } else {
            var popClass = "text-danger";
        }
        if (growth['pollutionGrowth'] > 0) {
            var polClass = "text-danger";
        } else {
            var polClass = "text-success";
        }
        $('#defenseGrowth').html('+' + Math.round(growth['defenseGrowth'] * 100) / 100 + '/turn');
        $('#industryGrowth').html('+' + Math.round(growth['industryGrowth'] * 100) / 100 + '/turn');
        $('#populationGrowth').html('<i class="fa fa-user-plus"></i>' + Math.round(growth['populationGrowth'] * 100) / 100 + '/turn');
        $('#populationGrowth').removeClass().addClass(popClass);
        $('#pollutionGrowth').html(Math.round(growth['pollutionGrowth'] * 100) / 100 + '/turn');
        $('#pollutionGrowth').prepend($('#pollutionIcon').clone());
        $('#pollutionGrowth').removeClass().addClass(polClass);
        $('#shipProduction').html(Math.round(growth['shipProduction'] * 100) / 100 + ' bc/turn');
        $('#researchNextTurn').html(Math.round(growth['researchNextTurn'] * 100) / 100 + ' bc/turn');
    }

    /**
     * Store slider values from the planet control form for submission.
     */
    storeSliderValues(storageHandler) {
        var planets = this.getPlanetObjectsForStar($('#parentStarID').val());
        var planetID = $('#planetID').val();
        this.sliderIDs.forEach(function(slider) {
            planets[planetID][slider] = $('#'+slider).val();
        });
        planets[planetID]['focus'] = $('.focus').attr('for');
        storageHandler.storeData({ 'planets': planets });
        this.showPlanetGrowth(planetID);
        this.addPlanetToStar(planetID, $('#parentStarID').val());
    }

    /**
     * stores a list of selected planets in localStorage
     * 
     * @param {int}
     *            starID the id of the parent star for the selected planet.
     * @param {int}
     *            planetID the id of the selected planet.
     */
    static rememberSelectedPlanet(starID, planetID) {
        var selectedPlanets = {};
        if (localStorage.getItem('selected_planets') !== null) {
            selectedPlanets = JSON.parse(localStorage.getItem('selected_planets'));
        }
        selectedPlanets[starID] = planetID;
        localStorage.setItem('selected_planets', JSON.stringify(selectedPlanets));
    }

    /**
     * get the selected planet for a star from the list of selected planets
     * stored in localstorage.
     * 
     * @param {int}
     *            starID the id of the selected star
     * @return {int,null} returns the id of the selected planet if it is found
     *         in localstorage. Returns null if the star has not been visited
     *         before.
     */
    static getSelectedPlanetID(starID) {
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
    refresh() {
        var self = this;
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
                    html += '<li class="nav-item"><a id="planetTab' + id + '" class="nav-link p-1 planet-tab" data-planet-id="' + id + '"role="tab">' + planets[id] + '</a></li>';
                };
                $('#selectPlanet').html(html);
                $('#selectPlanet>li>a').click(function(){
                    $('.planet-tab').removeClass('active');
                    $(this).addClass('active');
                    var planetID = $(this).attr('data-planet-id');
                    self.resetSliderValues(planetID);
                    Planets.rememberSelectedPlanet(starID, planetID);
                    self.showPlanetGrowth(planetID);
                });
                var selectedPlanet = Planets.getSelectedPlanetID(starID);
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
     * Add labels to stars.
     */
    addStarLabels(players) {
        var self = this;
        $('.star-container').each(function() {
            var star = { 'id': $(this).attr('data-star-id'), 'name': $(this).attr('data-star-name'), 'type': $(this).attr('data-star-type') };
            var planets = self.getPlanetObjectsForStar(star.id);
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
                    var numChars = Math.floor(star.name.length / numOwners);
                    var re = new RegExp('.{1,' + numChars + '}', 'g');
                    var label = star.name.match(re);
                    var i;
                    for (i = 0; i < numOwners; i++) {
                        assembledLabel += '<tspan fill="' + players[owners[i]]['color'] + '">' + label[i] + '</tspan>';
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
} // class Planets

class StorageHandler {
    constructor() {
        this.submitTimeout = 5;
        this.storedData = ['players', 'planets', 'stars']
    }

    /**
     * delay the automatic data submission that is triggered by all user input
     * (in realtime mode) by 5 seconds.
     */
    startSubmitCountdown() {
        this.submitTimer = 5;
        this.submitAfterCountdown();
    }

    /**
     * Automatically submit data after 5 seconds. (Only used in realtime mode).
     */
    submitAfterCountdown(){
        if (this.submitTimer < 1) {
            this.submitStoredData();
        } else {
            setTimeout(function() {
                this.submitTimer -= 1;
                this.submitAfterCountdown();
            }, 1000);
        }
    }

    /**
     * Load data from localStorage.
     * 
     * @param {string}
     *            field Name of field that should be loaded.
     */
    loadStoredData(field) {
        return JSON.parse(localStorage.getItem(field));
    }

    /**
     * Store data in localStorage.
     * 
     * Only fields defined in the storedData array are stored.
     * 
     * @param {Object}
     *            data Data to be stored. Objec of the form {"fieldName": {data
     *            to be stored}, "otherFieldName": {more data to be stored}}.
     */
    storeData(data) {
        for (var i = 0; i < this.storedData.length; i++) {
            if (data[this.storedData[i]]) {
                var existingData = this.loadStoredData(this.storedData[i]);
                if (existingData !== null) {
                    for (var uid in existingData) {
                        if (!data[this.storedData[i]][uid]) {
                            data[this.storedData[i]][uid] = existingData[uid];
                        }
                    }
                }
                localStorage.setItem(this.storedData[i], JSON.stringify(data[this.storedData[i]]));
            }
        }
    }

    /**
     * Submit stored data to the server and delete the local copy on success.
     */
    submitStoredData(callback) {
        var data = {};
        data.data = {};
        var self = this;
        for (var i = 0; i < this.storedData.length; i++) {
            var existingData = this.loadStoredData(this.storedData[i]);
            if (existingData !== null) {
                data['data'][this.storedData[i]] = existingData;
            }
        }
        $.post('http://'+ document.domain + '/play.php?action=store_user_input', data)
        .done(function(data,textStatus,jqXHR) {
            self.deleteStoredData();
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
    deleteStoredData() {
        for (var i = 0; i < this.storedData.length; i++) {
            localStorage.removeItem(this.storedData[i]);
        }
    }
} // class StorageHandler

/**
 * Get game data and store in localStorage.
 */
var getPlayerGameData = function() {
    return $.post('http://'+ document.domain + '/play.php?action=get_player_game_data', { 'data': { 'currentPlayer': currentPlayer}});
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
    return $.post('http://'+ document.domain + '/play.php?action=new_galaxy', { 'data': { 'num_stars': numStars, 'currentPlayer': currentPlayer}});
}

var processGameData = function(data) {
    var gameData = {};
    gameData['players'] = new Players(data['players']);
    gameData['stars'] = new Stars(data['stars']);
    gameData['storage'] = new StorageHandler();
    gameData['planets'] = new Planets(data['planets'], gameData['players'], gameData['storage']);
    return gameData;
}


/**
 * proceed to the next turn.
 */
var nextTurn = function() {
    return $.post('http://'+ document.domain + '/play.php?action=next_turn', { 'data': { 'currentPlayer': currentPlayer}})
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
var gameData;
/**
 * Code to be executed on page load.
 */
$(function (){
    getPlayerGameData().done(function(data,textStatus,jqXHR) {
         gameData = processGameData(data);
    });
	$('.slider-label').click(function() {
		$('.slider-label.focus').removeClass('focus');
		$(this).addClass('focus');
		gameData.planets.storeSliderValues(gameData.storage);
	});
	$('#planetInfo').find('input[type="range"]').change(function(){
	    Planets.adjustPlanetSliderValues($(this));
        gameData.planets.storeSliderValues(gameData.storage);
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
        localStorage.removeItem('selected_planets');
        gameData.storage.deleteStoredData();
        newGalaxy($('#numStars').val()).done(function(data,textStatus,jqXHR) {
            gameData = processGameData(data);
        });
        e.preventDefault();
    });
	$('#endTurn').click(function(e) {
        var activeStarID = $('.star.active').parent().attr('data-star-id');
	    gameData.storage.submitStoredData(function() {
	        nextTurn().done(function(data,textStatus,jqXHR) {
	            gameData = processGameData(data);
	            if (activeStarID) {
	                $('#star' + activeStarID).find('.star').click();
	            }
	        });
	    });
	    e.preventDefault();
	});
    $('[data-toggle="tooltip"]').tooltip();
});