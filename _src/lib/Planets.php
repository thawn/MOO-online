<?php

/**
 *
 * @author Till Korten
 *        
 */
class Planets extends Database_Table {
	
	/**
	 * Contents of the planet_environments database table.
	 *
	 * @var array
	 */
	private $planet_environments;
	
	/**
	 * Number of planet environments.
	 *
	 * @var int
	 */
	private $num_environments;
	
	/**
	 * Contents of the planet_specials database table.
	 *
	 * @var array
	 */
	private $planet_specials;
	
	/**
	 * Contents of the planet_sizes database table.
	 *
	 * @var array
	 */
	private $planet_sizes;
	
	/**
	 * Number of planet sizes.
	 *
	 * @var int
	 */
	private $num_sizes;
	
	/**
	 *
	 * @param PDO $dbh
	 * @param string $_
	 *        	dummy kept for compatibility with parent class.
	 * @param array $__
	 *        	dummy kept for compatibility with parent class.
	 */
	public function __construct(PDO $dbh, string $_ = '', array $__ = []) {
		parent::__construct( $dbh, 'planets' );
		$this->planet_environments = $this->get_db_table( 'planet_environments' );
		$this->planet_specials = $this->convert_rows_to_columns( $this->get_db_table( 'planet_specials' ) );
		$this->planet_sizes = $this->get_db_table( 'planet_sizes' );
		$this->num_environments = count( $this->planet_environments );
		$this->num_sizes = count( $this->planet_sizes );
	}
	
	/**
	 * Get planet_specials.
	 *
	 * @return array
	 */
	public function get_planet_specials() {
		return $this->planet_specials;
	}
	
	/**
	 * Get data that player_id knows about the planets of the galaxy.
	 *
	 * @param int $player_id
	 */
	public function get_known_data_for($player_id) {
		$data = [ ];
		$owned = $this->get_db_data( 'WHERE owner_id="' . $player_id . '"' );
		foreach ($owned as $planet) {
			$data['owned'][$planet[$this->primary]] = $planet;
		}
		/**
		 *
		 * @todo implement planet exploration properly
		 */
		$explored = $this->get_db_data( 'WHERE owner_id!="' . $player_id . '" OR owner_id IS NULL' );
		foreach ($explored as $planet) {
			$data['explored'][$planet[$this->primary]] = $planet;
		}
		return $data;
	}
	
	/**
	 * Add a new homeworld planet to a star system for a given player.
	 *
	 * @param array $player
	 *        	array containing the player data.
	 */
	public function add_homeworld(array $player) {
		$insert_planet = $this->dbh->prepare( 'INSERT INTO planets (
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
	
	/**
	 * Update an existing planet as the homeworld for a given player.
	 *
	 * @param array $planet
	 *        	the planet data.
	 * @param array $player
	 *        	the player data.
	 */
	function update_homeworld(array $planet, array $player) {
		$update_planet = $this->dbh->prepare( 'UPDATE planets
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
	
	/**
	 * create planets for each star in the database
	 *
	 * planets are affected by the star type columns: mineral_bonus, eco_bonus, environment_bonus, size_bonus
	 *
	 * @param object $dbh
	 *        	PDO database handler.
	 * @param int $debug
	 *        	debugging level.
	 * @return void
	 */
	public function create_planets(array $stars, Star_Types $star_types) {
		$planets = array ();
		$letters = range( 'b', 'z' );
		foreach ( $stars as $star ) {
			$num_planets = floor( (mt_rand( 0, 6 ) + mt_rand( 0, 6 )) / 2 );
			for($i = 0; $i < $num_planets; $i ++) {
				$props = $this->get_random_planet_props( $star['type'], $star_types, $i );
				$planets[] = array (
						'star_id' => $star['id'],
						'name' => $star['name'] . ' ' . $letters[$i],
						'environment' => $props['environment'],
						'size' => $props['size'],
						'special' => $this->assign_random_specials( $star['type'], $star_types ),
						'max_pop' => $props['max_pop'] 
				);
			}
		}
		$this->delete_all_data_from_db();
		$this->insert( $planets );
	}
	
	/**
	 * generate a random number, apply a bonus and make sure the number stays within the limits.
	 *
	 * @param int $min
	 *        	lower limit.
	 * @param int $max
	 *        	upper limit.
	 * @param int $bonuses
	 *        	bonus percentage added to random number (can also be negative).
	 * @return int
	 */
	public static function rand_range_bonus($min, $max, $bonuses) {
		$input = $min + ( int ) (((mt_rand( 0, 100 ) + $bonuses) / 100) * ($max - $min));
		if ($input < $min) {
			$input = $min;
		} elseif ($input > $max) {
			$input = $max;
		}
		return $input;
	}
	public function get_random_planet_props(string $star_type, Star_Types $star_types, int $planet_no = 0) {
		$env = $this->rand_range_bonus( 0, $this->num_environments - 2, ($planet_no == 3) + $star_types->get_bonus( $star_type, 'environment' ) );
		$size = $this->rand_range_bonus( 0, $this->num_sizes - 1, $star_types->get_bonus( $star_type, 'size' ) );
		$props = array (
				'environment' => $this->planet_environments[$env]['environment'],
				'size' => $this->planet_sizes[$size]['size'],
				'max_pop' => round( $this->planet_sizes[$size]['population'] * $this->planet_environments[$env]['population_factor'] ) 
		);
		return $props;
	}
	
	/**
	 * Assign specials to planets depending on star type and boni
	 *
	 * @param object $dbh
	 *        	PDO database handler.
	 * @param int $debug
	 *        	debugging level.
	 * @param string $star_type
	 *        	star type.
	 * @param array $star_types
	 *        	array of available star types and associated boni.
	 * @param array $planet_specials
	 *        	array of available planet specials and associated boni/mali.
	 * @return string comma separated list of specials.
	 */
	public function assign_random_specials(string $star_type, Star_Types $star_types) {
		$special = array ();
		foreach ( array_unique( $this->planet_specials['applied_to'] ) as $bonus_target ) {
			$dice_roll = $this->rand_range_bonus( 0, 100, $star_types->get_bonus( $star_type, $bonus_target ) );
			$candidates = array_keys( $this->planet_specials['applied_to'], $bonus_target );
			$current_special = '';
			foreach ( $candidates as $key ) {
				if ($this->planet_specials['prob_cutoff'][$key] < 50) {
					if ($dice_roll < $this->planet_specials['prob_cutoff'][$key]) {
						$current_special = $this->planet_specials['special'][$key];
						break;
					}
				} elseif ($this->planet_specials['prob_cutoff'][$key] > 50) {
					if ($dice_roll > $this->planet_specials['prob_cutoff'][$key]) {
						$current_special = $this->planet_specials['special'][$key];
					}
				}
			}
			if ($current_special) {
				$special[] = $current_special;
			}
		}
		if (empty( $special )) {
			return 'none';
		} else {
			return implode( ',', $special );
		}
	}
	
	/**
	 * create a homeworld for each player.
	 *
	 * @param array $players
	 *        	Data of the players for whom homeworlds should be created.
	 * @return void
	 */
	public function create_homeworlds(array $players) {
		foreach ( $players as $player ) {
			$planets = $this->get_db_data( 'WHERE star_id=' . $player['id'] );
			$num_planets = count( $planets );
			/**
			 *
			 * @todo : make sure the planets in the start solar system have approximately the same value for all players
			 */
			if ($num_planets) {
				$planet = mt_rand( 0, $num_planets - 1 );
				$this->update_homeworld( $planets[$planet], $player );
			} else {
				$this->add_homeworld( $player );
			}
			$homeworlds = $this->get_db_data( 'WHERE owner_id=' . $player['id'] );
			for($i = 0; $i < count( $homeworlds ); $i ++) {
				$homeworlds[$i]['stats'] = json_encode( $this->calculate_planet_stats( $homeworlds[$i], $player ) );
			}
			$this->update( $homeworlds );
		}
	}
	
	/**
	 * functions to process next turn:
	 */
	
	/**
	 * Calculate population growth.
	 *
	 * Population grows exponentially until about 90 % of the planets maximum.
	 * At that point the growth slows down until the maximum population is reached.
	 * If the population is greater than the maximum population (because the planet became less hospitable),
	 * the population declines exponentially until it reaches the new maximum.
	 *
	 * @param float $pop
	 *        	Current population.
	 * @param float $growth
	 *        	Exponent of population growth. Default: 1.05.
	 * @param int $max_pop
	 *        	Population maximum for planet.
	 * @return float New population after next turn.
	 */
	private static function calculate_population_growth($pop, $growth = 0.07, $max_pop) {
		if ($pop < $max_pop) {
			$new_pop = $pop + $pop * $growth;
			if ($new_pop < 0.8 * $max_pop) {
				$pop = $new_pop;
			} else {
				$pop += ($max_pop - $pop) * $growth * 3 + $growth * $max_pop / 10;
			}
			if ($pop > $max_pop) {
				$pop = $max_pop;
			}
		} elseif ($pop > $max_pop) {
			$pop -= 0.05 + ($pop - $max_pop) / 2;
			if ($pop < $max_pop) {
				$pop = $max_pop;
			}
		}
		if ($pop < 0.1) {
			$pop = 0.1;
		}
		return $pop;
	}
	
	/**
	 * Calculate the current stats for a planet.
	 *
	 * @param array $planet
	 *        	array containing the planet data.
	 * @param array $player
	 *        	array containing the player data.
	 * @return array
	 */
	private function calculate_planet_stats($planet, $player) {
		$stats = [ ];
		$stats['useable_industry'] = $planet['industry'] < $player['industry_per_capita'] * $planet['population'] ? $planet['industry'] : $player['industry_per_capita'] * $planet['population'];
		$stats['max_industry'] = $planet['max_pop'] * $player['industry_per_capita'];
		$stats['current_gdp'] = $planet['population'] * 10 + $stats['useable_industry'];
		$stats['clean_eco_cost'] = $stats['useable_industry'] * $player['waste'] * $player['waste_cost'];
		$bonus['industry'] = $player['gdp'];
		$bonus['research'] = $player['research'];
		$bonus['pop_growth'] = $player['pop_growth'];
		$specials = explode( ',', $planet['special'] );
		foreach ( $specials as $special ) {
			$key = array_search( $special, $this->planet_specials['special'] );
			if ($key !== FALSE) {
				$bonus[$this->planet_specials['applied_to'][$key]] *= $this->planet_specials['bonus_factor'][$key];
			}
		}
		$stats['bonus'] = $bonus;
		return $stats;
	}
	
	/**
	 * make sure that the total sum of all resource allocation sliders is 100.
	 *
	 * @param array $planet
	 *        	array containing the planet data.
	 * @throws Exception if the total sum of all resource allocation sliders is not 100
	 * @return array containing the planet data.
	 */
	private static function ensure_slider_sum($planet) {
		$sliderSum = $planet['shipResources'];
		$sliderSum += $planet['defenseResources'];
		$sliderSum += $planet['industryResources'];
		$sliderSum += $planet['ecoResources'];
		$sliderSum += $planet['researchResources'];
		if ($sliderSum != 100) {
			throw new Exception( 'The total sum of all resource allocation sliders must be 100.' );
		}
		return $planet;
	}
	
	/**
	 * Update planets according to the game rules.
	 *
	 * @param array $player
	 *        	array containing the player data.
	 * @return array
	 */
	public function next_turn($player) {
		$planets = $this->get_db_data( 'WHERE owner_id=' . $player['id'] );
		$production['research'] = 0;
		foreach ( $planets as $id => $planet ) {
			$planets[$id] = $this->ensure_slider_sum( $planets[$id] );
			$stats = $this->calculate_planet_stats( $planets[$id], $player );
			$planets[$id]['stats'] = json_encode( $stats );
			/**
			 *
			 * @todo produce ships
			 *       $ship_production = $planets[$id]['shipResources'] / 100 * $stats['current_gdp'] * $bonus['industry'];
			 */
			$planets[$id]['defense'] += $planets[$id]['defenseResources'] / 100 * $stats['current_gdp'] * $stats['bonus']['industry'] / $player['defense_cost'];
			$surplus_eco = $planets[$id]['ecoResources'] / 100 * $stats['current_gdp'] - $stats['clean_eco_cost'];
			if ($surplus_eco > 0) {
				/**
				 *
				 * @todo : terraforming
				 */
				$popgrowth_eco = $surplus_eco;
				if ($planets[$id]['pollution'] > 0) {
					$popgrowth_eco -= $planets[$id]['pollution'];
					if ($popgrowth_eco < 0) {
						$popgrowth_eco = 0;
					}
					$planets[$id]['pollution'] -= $surplus_eco / $player['waste_cost'];
					if ($planets[$id]['pollution'] < 0) {
						$planets[$id]['pollution'] = 0;
					}
				}
				$planets[$id]['population'] += $popgrowth_eco / $player['additional_pop_cost'];
			} else {
				$planets[$id]['pollution'] += abs( $surplus_eco ) * $player['waste'];
			}
			$effective_max_pop = $planets[$id]['max_pop'] - $planets[$id]['pollution'] / 10;
			if ($effective_max_pop < 0.1) {
				$effective_max_pop = 0.1;
				$planets[$id]['shipResources'] = 0;
				$planets[$id]['defenseResources'] = 0;
				$planets[$id]['industryResources'] = 0;
				$planets[$id]['ecoResources'] = 100;
				$planets[$id]['researchResources'] = 0;
			}
			$planets[$id]['population'] = $this->calculate_population_growth( $planets[$id]['population'], $stats['bonus']['pop_growth'], $effective_max_pop );
			$planets[$id]['industry'] += $planets[$id]['industryResources'] / 100 * $stats['current_gdp'] * $stats['bonus']['industry'] / $player['industry_cost'];
			if ($planets[$id]['industry'] > $stats['max_industry']) {
				$planets[$id]['industry'] = $stats['max_industry'];
			}
			$production['research'] += $planets[$id]['researchResources'] / 100 * $stats['current_gdp'] * $stats['bonus']['research'];
		}
		$this->update( $planets );
		return $production;
	}
}
?>
