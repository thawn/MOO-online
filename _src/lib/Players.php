<?php

/**
 *
 * @author korten
 *        
 */
class Players extends Database_Table {
	
	/**
	 *
	 * @param PDO $dbh
	 * @param string $_
	 *        	dummy kept for compatibility with parent class.
	 * @param array $__
	 *        	dummy kept for compatibility with parent class.
	 */
	public function __construct(PDO $dbh, string $_ = '', array $__ = []) {
		parent::__construct( $dbh, 'players' );
	}
	
	/**
	 * Add new players.
	 *
	 * @param array $players
	 */
	function add_players(array $players) {
		$sth = $this->dbh->prepare( 'INSERT INTO players (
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
	
	/**
	 * create a random color for a user.
	 *
	 * @param string $username
	 *        	Name of the user.
	 * @return string
	 */
	private function usercolor($username) {
		$colorStep = 24;
		$range = 8 * $colorStep;
		$factor = $range / 256;
		$offset = 255 - $range;
		
		$base_hash = substr( md5( $username ), 0, 6 );
		$colors = [ ];
		for($i = 0; $i < 3; $i ++) {
			$colors[$i] = hexdec( substr( $base_hash, $i * 2, 2 ) );
			$colors[$i] = floor( (floor( $colors[$i] * $factor ) + $offset) / $colorStep ) * $colorStep;
		}
		return sprintf( '#%02x%02x%02x', $colors[0], $colors[1], $colors[2] );
	}
	
	/**
	 * create players.
	 *
	 * @param int $num_players
	 *        	number of players to create.
	 * @return array
	 */
	public function create_players($num_players = 2) {
		for($i = 0; $i < $num_players; $i ++) {
			$players[$i] = array (
					'name' => 'Player ' . ($i + 1),
					'species' => 'Human',
					'color' => $this->usercolor( 'Player ' . ($i + 1) ) 
			);
		}
		$this->delete_all_data_from_db();
		$this->add_players( $players );
		return $this->get_db_data();
	}
	
	/**
	 * Get data that player_id knows about the players of the galaxy.
	 *
	 * @param int $player_id
	 */
	public function get_known_data_for($player_id) {
		$data = [ ];
		$player = $this->get_db_data( 'WHERE id="' . $player_id . '"' );
		$data['player'] = array (
				$player_id => reset( $player ) 
		);
		/**
		 *
		 * @todo implement known players
		 */
		$known_players = $this->get_db_data( 'WHERE id!="' . $player_id . '"' );
		$public_properties = [ 
				'id',
				'name',
				'color',
				'species' 
		];
		foreach ( $known_players as $player ) {
			foreach ( $public_properties as $prop ) {
				$data['opponents'][$player['id']][$prop] = $player[$prop];
			}
		}
		return $data;
	}
}

