<?php

/**
 *
 * @author Till Korten
 *        
 */
class Planets extends Database_Table {
	
	/**
	 *
	 * @param PDO $dbh
	 * @param string $_
	 *        	dummy kept for compatibility with parent class.
	 * @param array $__
	 *        	dummy kept for compatibility with parent class.
	 */
	public function __construct(PDO $dbh, string $_, array $__) {
		parent::__construct( $dbh, 'planets', $create_table );
	}
	
	/**
	 * Add planets.
	 * @param array $planets
	 *        	array containing the planet data.
	 */
	function add_planets($planets) {
		$this->store_data($planets);
	}
	
}
?>
