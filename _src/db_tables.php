<?php
/**
 * collection of functions dealing with database tables
 */

/**
 * @todo create a class for each table
 */

/**
 * requires the base database functions from db.php
 */
require 'db.php';
/**
 * @param object $dbh
 *        	PDO database handler.
 * @return string
 */
function reset_planets($dbh) {
	return $dbh->exec('DROP TABLE IF EXISTS planets; CREATE TABLE IF NOT EXISTS planets
	(
		id INT(11) NOT NULL AUTO_INCREMENT,
		star_id INT NOT NULL,
		name varchar(255) CHARACTER SET utf8,
		environment varchar(30) CHARACTER SET utf8 DEFAULT "barren",
		size varchar(30) CHARACTER SET utf8 DEFAULT "medium",
		special TEXT CHARACTER SET utf8 DEFAULT "none",
		max_pop FLOAT NOT NULL DEFAULT 0,
		owner_id INT,
		industry FLOAT DEFAULT 0,
		population FLOAT DEFAULT 0,
		defense FLOAT DEFAULT 0,
		pollution FLOAT DEFAULT 0,
		focus varchar(30) CHARACTER SET utf8 DEFAULT "industryResources",
        shipResources INT DEFAULT 0,
        defenseResources INT DEFAULT 0,
        industryResources INT DEFAULT 100,
        ecoResources INT DEFAULT 0,
        researchResources INT DEFAULT 0,
        stats TEXT DEFAULT "{}",
 		PRIMARY KEY (id)
	)');
}
/**
 * @param object $dbh
 *        	PDO database handler.
 * @param array $planet
 *        	array containing the planet data.
 */
function add_planets($dbh,$planets) {
	$sql = assemble_sql_insert( $dbh, 'planets', $planets );
	$dbh->exec( $sql );
}
/**
 * @todo function colonize_planet($dbh, $player, $planet) {
 * 
 */

/**
 * Add a new planet to a star system for a given player.
 * 
 * @param object $dbh
 *        	PDO database handler.
 * @param array $player
 *        	array containing the player data.
 */
function add_homeworld($dbh,$player) {
	$insert_planet = $dbh->prepare( 'INSERT INTO planets (
star_id,
name,
environment,
size,
special,
max_pop,
owner_id,
population,
industry
) SELECT
:star_id,
:name,
species.optimal_env,
species.planet_size,
species.planet_special,
planet_sizes.population * planet_environments.population_factor,
:owner,
species.planet_start_pop,
species.planet_start_industry
FROM species, planet_sizes, planet_environments
WHERE species.name LIKE :species
AND planet_sizes.size LIKE species.planet_size
AND planet_environments.id=12' );
	$insert_planet->execute( array (
			':star_id' => $player['id'],
			':species' => $player['species'],
			':owner' => $player['id'],
			':name' => $player['homeworld_name']
	) );
}
function update_homeworld($dbh,$planet,$player) {
	$update_planet = $dbh->prepare( 'UPDATE planets
JOIN (species, planet_sizes, planet_environments) ON (species.name LIKE :species
AND planet_sizes.size LIKE species.planet_size
AND planet_environments.id=12)
SET
planets.star_id = :star_id,
planets.name = :name,
planets.environment = species.optimal_env,
planets.size = species.planet_size,
planets.special = species.planet_special,
planets.max_pop = planet_sizes.population * planet_environments.population_factor,
planets.owner_id = :owner,
planets.population = species.planet_start_pop,
planets.industry = species.planet_start_industry
WHERE planets.id LIKE :id
' );
	$update_planet->execute( array (
			':id' => $planet['id'],
			':star_id' => $planet['star_id'],
			':species' => $player['species'],
			':owner' => $player['id'],
			':name' => $player['homeworld_name']
	) );
}
function reset_stars($dbh) {
	return $dbh->exec('DROP TABLE IF EXISTS stars; CREATE TABLE IF NOT EXISTS stars
	(
		id INT(11) NOT NULL AUTO_INCREMENT,
		type varchar(30) CHARACTER SET utf8 DEFAULT "red",
		name varchar(255) CHARACTER SET utf8,
		x FLOAT NOT NULL,
		y FLOAT NOT NULL,
		PRIMARY KEY (id)
	)');
}
function add_stars($dbh,$stars) {
	$sql = assemble_sql_insert( $dbh, 'stars', $stars );
	return $dbh->exec( $sql );
}
function reset_players($dbh) {
	return $dbh->exec('DROP TABLE IF EXISTS players; CREATE TABLE IF NOT EXISTS players
	(
		id INT(11) NOT NULL AUTO_INCREMENT,
		name varchar(255) CHARACTER SET utf8 NOT NULL,
		color varchar(255) CHARACTER SET utf8 NOT NULL,
		species varchar(255) CHARACTER SET utf8 DEFAULT "Human",
		homeworld_name varchar(255) CHARACTER SET utf8 DEFAULT "Earth",
		optimal_env varchar(255) CHARACTER SET utf8 NOT NULL DEFAULT "terran",
		gdp FLOAT NOT NULL DEFAULT 1,
		research FLOAT NOT NULL DEFAULT 1,
		industry_per_capita FLOAT NOT NULL DEFAULT 10,
		pop_growth FLOAT NOT NULL DEFAULT 0.07,
		waste FLOAT NOT NULL DEFAULT 1,
		additional_pop_cost FLOAT NOT NULL DEFAULT 200,
		industry_cost FLOAT NOT NULL DEFAULT 10,
		waste_cost FLOAT NOT NULL DEFAULT 0.5,
		defense_cost FLOAT NOT NULL DEFAULT 1000,
 		PRIMARY KEY (id)
	)' );
}
function add_players($dbh,$players) {
	$sth = $dbh->prepare( 'INSERT INTO players (
name,
color,
species,
homeworld_name,
optimal_env,
gdp,
research,
industry_per_capita,
pop_growth,
waste,
additional_pop_cost,
industry_cost,
waste_cost,
defense_cost
) SELECT
:name,
:color,
name,
homeworld_name,
optimal_env,
gdp,
research,
industry_per_capita,
pop_growth,
waste,
additional_pop_cost,
industry_cost,
waste_cost,
defense_cost
FROM species WHERE name LIKE :species' );
	foreach ( $players as $player ) {
		$sth->execute( $player );
	}
}
?>